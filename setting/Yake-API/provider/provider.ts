// 模型接入层：按 model.api 分派协议。
//   chat-completions -> /chat/completions（OpenAI 兼容，SSE）
//   responses        -> /responses（OpenAI Responses，SSE）
// messages / interactions 暂未实现，调用时返回明确错误。
// 参考：opencode packages/ai/src/protocols/openai-chat.ts、openai-responses.ts

import type { RuntimeConfig } from "../config/config.ts"
import { proxyFetch, proxyState } from "../http/http.ts"

export type ToolCall = {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool"
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
  name?: string
}

export type ChatTool = {
  type: "function"
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export type Usage = {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number }
  completion_tokens_details?: { reasoning_tokens?: number }
}

export type ProviderDelta =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool-call"; index: number; id?: string; name?: string; arguments?: string }
  | { type: "usage"; usage: Usage }
  | { type: "finish"; reason: string | null }

export class ProviderError extends Error {
  readonly status?: number
  readonly detail?: string

  constructor(message: string, options?: { status?: number; detail?: string }) {
    super(message)
    this.name = "ProviderError"
    this.status = options?.status
    this.detail = options?.detail
  }
}

type StreamOptions = {
  signal?: AbortSignal
  sessionId?: string
}

type SseFrame = {
  event?: string
  data: string
}

function joinEndpoint(baseUrl: string, suffix: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${suffix.replace(/^\/+/, "")}`
}

function buildHeaders(config: RuntimeConfig, sessionId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    ...config.headers,
  }
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`
  if (config.provider.session_header && sessionId) headers[config.provider.session_header] = sessionId
  return headers
}

async function postJson(
  url: string,
  body: unknown,
  config: RuntimeConfig,
  sessionId: string | undefined,
  signal: AbortSignal | undefined,
): Promise<Response> {
  const timeout = AbortSignal.timeout(config.timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  let lastError: unknown
  const attempts = 1 + Math.max(0, config.maxRetries)

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await proxyFetch(url, {
        method: "POST",
        headers: buildHeaders(config, sessionId),
        body: JSON.stringify(body),
        signal: combined,
      })

      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => "")
        throw new ProviderError(`模型返回 HTTP ${response.status}`, {
          status: response.status,
          detail: detail.slice(0, 4000),
        })
      }
      return response
    } catch (error) {
      if (signal?.aborted) throw error
      if (error instanceof ProviderError) throw error
      lastError = error
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
    }
  }

  const cause = (lastError as { cause?: { code?: string; message?: string } }).cause
  const suffix = cause?.code ?? cause?.message
  const proxyHint =
    proxyState().active && (cause?.code === "ECONNREFUSED" || suffix === "ECONNREFUSED")
      ? "（本地代理未启动或端口不对）"
      : ""
  throw new ProviderError(
    `请求模型失败：${(lastError as Error)?.message ?? String(lastError)}${suffix ? ` (${suffix})` : ""}${proxyHint}`,
  )
}

function parseSseBlock(block: string): SseFrame | null {
  let event: string | undefined
  const data: string[] = []
  for (const rawLine of block.split("\n")) {
    const line = rawLine.replace(/\r$/, "")
    if (line.startsWith("event:")) {
      event = line.slice(6).trim()
      continue
    }
    if (line.startsWith("data:")) data.push(line.slice(5).trimStart())
  }
  if (!data.length) return null
  return { event, data: data.join("\n") }
}

async function* readSse(response: Response): AsyncGenerator<SseFrame> {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      buffer = buffer.replace(/\r\n/g, "\n")

      let boundary = buffer.indexOf("\n\n")
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const frame = parseSseBlock(block)
        if (frame) yield frame
        boundary = buffer.indexOf("\n\n")
      }
    }
    const tail = parseSseBlock(buffer)
    if (tail) yield tail
  } finally {
    reader.releaseLock()
  }
}

function parseJson(data: string): unknown {
  try {
    return JSON.parse(data)
  } catch {
    return undefined
  }
}

// ---------- chat-completions ----------

type ChatPayload = {
  choices?: Array<{
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
      tool_calls?: Array<{
        index?: number
        id?: string
        function?: { name?: string; arguments?: string }
      }>
    }
    finish_reason?: string | null
  }>
  usage?: Usage
}

function buildChatBody(
  config: RuntimeConfig,
  messages: ChatMessage[],
  tools: ChatTool[],
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: config.model.id,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  }
  if (!config.reasoningEffort && typeof config.temperature === "number") body.temperature = config.temperature
  if (config.maxOutputTokens) body.max_tokens = config.maxOutputTokens
  if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort
  if (tools.length) {
    body.tools = tools
    body.tool_choice = "auto"
  }
  return body
}

async function* streamChatCompletions(
  endpoint: string,
  config: RuntimeConfig,
  messages: ChatMessage[],
  tools: ChatTool[],
  options: StreamOptions,
): AsyncGenerator<ProviderDelta> {
  const response = await postJson(endpoint, buildChatBody(config, messages, tools), config, options.sessionId, options.signal)
  let latestUsage: Usage | undefined

  for await (const frame of readSse(response)) {
    if (frame.data === "[DONE]") continue
    const payload = parseJson(frame.data) as ChatPayload | undefined
    if (!payload) continue

    // 部分网关会在每个 chunk 重复带 usage，只保留最后一次，结束时统一发一次。
    if (payload.usage) latestUsage = payload.usage

    const choice = payload.choices?.[0]
    if (!choice) continue
    const delta = choice.delta
    if (delta?.content) yield { type: "text", text: delta.content }

    const reasoning = delta?.reasoning_content ?? delta?.reasoning
    if (reasoning) yield { type: "reasoning", text: reasoning }

    for (const call of delta?.tool_calls ?? []) {
      yield {
        type: "tool-call",
        index: call.index ?? 0,
        id: call.id,
        name: call.function?.name,
        arguments: call.function?.arguments,
      }
    }

    if (choice.finish_reason) yield { type: "finish", reason: choice.finish_reason }
  }

  if (latestUsage) yield { type: "usage", usage: latestUsage }
}

// ---------- responses ----------

type ResponsesInputItem =
  | { role: "user" | "assistant"; content: Array<{ type: "input_text" | "output_text"; text: string }> }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string }

type ResponsesPayload = {
  type?: string
  delta?: string
  output_index?: number
  item?: { type?: string; id?: string; call_id?: string; name?: string; arguments?: string }
  response?: {
    status?: string
    output?: Array<{ type?: string; id?: string; call_id?: string; name?: string; arguments?: string }>
    usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number }
    error?: { message?: string } | null
  }
  error?: { message?: string }
  message?: string
}

function toResponsesInput(messages: ChatMessage[]): { instructions?: string; input: ResponsesInputItem[] } {
  const systems: string[] = []
  for (const message of messages) {
    if (message.role === "system" && message.content) systems.push(message.content)
  }

  const input: ResponsesInputItem[] = []
  for (const message of messages) {
    if (message.role === "system") continue

    if (message.role === "user") {
      input.push({ role: "user", content: [{ type: "input_text", text: message.content ?? "" }] })
      continue
    }

    if (message.role === "assistant") {
      if (message.content) {
        input.push({ role: "assistant", content: [{ type: "output_text", text: message.content }] })
      }
      for (const call of message.tool_calls ?? []) {
        input.push({
          type: "function_call",
          call_id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
        })
      }
      continue
    }

    input.push({ type: "function_call_output", call_id: message.tool_call_id ?? "", output: message.content ?? "" })
  }

  return { instructions: systems.length ? systems.join("\n\n") : undefined, input }
}

function buildResponsesBody(
  config: RuntimeConfig,
  messages: ChatMessage[],
  tools: ChatTool[],
): Record<string, unknown> {
  const { instructions, input } = toResponsesInput(messages)
  const body: Record<string, unknown> = { model: config.model.id, input, stream: true }
  if (instructions) body.instructions = instructions
  if (config.maxOutputTokens) body.max_output_tokens = config.maxOutputTokens
  if (config.reasoningEffort) body.reasoning = { effort: config.reasoningEffort, summary: "auto" }
  else if (typeof config.temperature === "number") body.temperature = config.temperature
  if (tools.length) {
    body.tools = tools.map((tool) => ({
      type: "function",
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters,
    }))
    body.tool_choice = "auto"
  }
  return body
}

async function* streamResponses(
  endpoint: string,
  config: RuntimeConfig,
  messages: ChatMessage[],
  tools: ChatTool[],
  options: StreamOptions,
): AsyncGenerator<ProviderDelta> {
  const response = await postJson(endpoint, buildResponsesBody(config, messages, tools), config, options.sessionId, options.signal)
  const seenCalls = new Set<string>()
  let sawText = false

  for await (const frame of readSse(response)) {
    if (frame.data === "[DONE]") continue
    const payload = parseJson(frame.data) as ResponsesPayload | undefined
    if (!payload) continue
    const type = payload.type ?? frame.event

    if (type === "response.output_text.delta") {
      if (payload.delta) {
        sawText = true
        yield { type: "text", text: payload.delta }
      }
      continue
    }

    if (type === "response.reasoning_summary_text.delta" || type === "response.reasoning_text.delta") {
      if (payload.delta) yield { type: "reasoning", text: payload.delta }
      continue
    }

    if (type === "response.output_item.added") {
      if (payload.item?.type === "function_call") {
        const callId = payload.item.call_id ?? payload.item.id
        if (callId) seenCalls.add(callId)
        yield {
          type: "tool-call",
          index: payload.output_index ?? 0,
          id: callId,
          name: payload.item.name,
        }
      }
      continue
    }

    if (type === "response.function_call_arguments.delta") {
      if (payload.delta) {
        yield { type: "tool-call", index: payload.output_index ?? 0, arguments: payload.delta }
      }
      continue
    }

    if (type === "response.completed" || type === "response.incomplete") {
      const usage = payload.response?.usage
      if (usage) {
        yield {
          type: "usage",
          usage: {
            prompt_tokens: usage.input_tokens,
            completion_tokens: usage.output_tokens,
            total_tokens: usage.total_tokens ?? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0),
          },
        }
      }

      // 兜底：有些网关只在 completed 里给完整 function_call。
      for (const item of payload.response?.output ?? []) {
        if (item.type !== "function_call") continue
        const callId = item.call_id ?? item.id
        if (!callId || seenCalls.has(callId)) continue
        seenCalls.add(callId)
        yield { type: "tool-call", index: 0, id: callId, name: item.name, arguments: item.arguments ?? "{}" }
      }

      // 兜底：完全没有 delta 文本时，从 output 里取一次。
      if (!sawText) {
        for (const item of payload.response?.output ?? []) {
          const text = (item as { type?: string; content?: Array<{ type?: string; text?: string }> }).content
          if (!text) continue
          for (const part of text) {
            if (part.type === "output_text" && part.text) {
              sawText = true
              yield { type: "text", text: part.text }
            }
          }
        }
      }

      yield { type: "finish", reason: payload.response?.status === "incomplete" ? "length" : "stop" }
      continue
    }

    if (type === "response.failed" || type === "error") {
      const message = payload.response?.error?.message ?? payload.error?.message ?? payload.message ?? "模型流式返回失败"
      throw new ProviderError(message)
    }
  }
}

// ---------- 对外 ----------

export function createProvider(config: RuntimeConfig) {
  const api = config.model.api ?? "chat-completions"

  return {
    get ready(): boolean {
      return Boolean(config.apiKey)
    },

    async *stream(messages: ChatMessage[], tools: ChatTool[] = [], options: StreamOptions = {}): AsyncGenerator<ProviderDelta> {
      if (!config.apiKey) {
        throw new ProviderError(`未配置 API 密钥：请设置环境变量 ${config.apiKeyEnv || "OPENCODE_GO_API_KEY"}`)
      }

      if (api === "chat-completions") {
        yield* streamChatCompletions(joinEndpoint(config.provider.base_url, "chat/completions"), config, messages, tools, options)
        return
      }
      if (api === "responses") {
        yield* streamResponses(joinEndpoint(config.provider.base_url, "responses"), config, messages, tools, options)
        return
      }
      throw new ProviderError(`暂不支持的模型协议：${api}（当前支持 chat-completions / responses）`)
    },
  }
}

export type Provider = ReturnType<typeof createProvider>
