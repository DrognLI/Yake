// 会话层：维护 UI 视图消息与发给模型的 transcript 两份状态，并向 UI 推送增量事件。

import { randomUUID } from "node:crypto"
import type { ChatMessage, ToolCall, Usage } from "../provider/provider.ts"

export type UiTool = {
  callId: string
  name: string
  input: string
  output?: string
  status: "running" | "ok" | "error"
  durationMs?: number
}

export type UiMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  reasoning?: string
  tools: UiTool[]
  createdAt: number
}

export type SessionMetrics = {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  cachedTokens: number
  lastPromptTokens: number
  tps: number
}

export type SessionEvent =
  | { type: "status"; state: "idle" | "running"; detail?: string }
  | { type: "metrics"; metrics: SessionMetrics }
  | { type: "message"; message: UiMessage }
  | { type: "text-delta"; messageId: string; text: string }
  | { type: "reasoning-delta"; messageId: string; text: string }
  | { type: "tool-start"; messageId: string; callId: string; name: string; input: string }
  | { type: "tool-end"; messageId: string; callId: string; status: "ok" | "error"; output: string; durationMs: number }
  | { type: "usage"; usage: Usage }
  | { type: "error"; message: string }
  | { type: "reset" }

export type SessionSnapshot = {
  id: string
  title: string
  status: "idle" | "running"
  messages: UiMessage[]
  metrics: SessionMetrics
}

export class Session {
  readonly id: string
  readonly createdAt: number
  updatedAt: number
  status: "idle" | "running" = "idle"
  title = "新会话"
  messages: UiMessage[] = []
  transcript: ChatMessage[] = []
  usage: Usage = {}
  metrics: SessionMetrics = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    lastPromptTokens: 0,
    tps: 0,
  }
  private runStartedAt = 0
  private runCompletion = 0

  private readonly emitEvent: (event: SessionEvent) => void
  private readonly messageIndex = new Map<string, UiMessage>()

  constructor(emit: (event: SessionEvent) => void, options: { id?: string; createdAt?: number } = {}) {
    this.id = options.id ?? randomUUID()
    this.createdAt = options.createdAt ?? Date.now()
    this.updatedAt = this.createdAt
    this.emitEvent = (event) => {
      this.updatedAt = Date.now()
      emit(event)
    }
  }

  snapshot(): SessionSnapshot {
    return {
      id: this.id,
      title: this.title,
      status: this.status,
      messages: this.messages,
      metrics: { ...this.metrics },
    }
  }

  addUser(text: string): UiMessage {
    if (this.title === "新会话") this.title = text.trim().slice(0, 24) || "新会话"
    const message: UiMessage = {
      id: `user_${randomUUID()}`,
      role: "user",
      content: text,
      tools: [],
      createdAt: Date.now(),
    }
    this.messages.push(message)
    this.messageIndex.set(message.id, message)
    this.transcript.push({ role: "user", content: text })
    this.emitEvent({ type: "message", message })
    return message
  }

  startAssistant(): string {
    const message: UiMessage = {
      id: `asst_${randomUUID()}`,
      role: "assistant",
      content: "",
      tools: [],
      createdAt: Date.now(),
    }
    this.messages.push(message)
    this.messageIndex.set(message.id, message)
    this.emitEvent({ type: "message", message })
    return message.id
  }

  appendText(messageId: string, text: string): void {
    const message = this.messageIndex.get(messageId)
    if (!message) return
    message.content += text
    this.emitEvent({ type: "text-delta", messageId, text })
  }

  appendReasoning(messageId: string, text: string): void {
    const message = this.messageIndex.get(messageId)
    if (!message) return
    message.reasoning = (message.reasoning ?? "") + text
    this.emitEvent({ type: "reasoning-delta", messageId, text })
  }

  toolStart(messageId: string, callId: string, name: string, input: string): void {
    const message = this.messageIndex.get(messageId)
    if (!message) return
    message.tools.push({ callId, name, input, status: "running" })
    this.emitEvent({ type: "tool-start", messageId, callId, name, input })
  }

  toolEnd(messageId: string, callId: string, status: "ok" | "error", output: string, durationMs: number): void {
    const message = this.messageIndex.get(messageId)
    const tool = message?.tools.find((entry) => entry.callId === callId)
    if (tool) {
      tool.status = status
      tool.output = output
      tool.durationMs = durationMs
    }
    this.emitEvent({ type: "tool-end", messageId, callId, status, output, durationMs })
  }

  recordAssistant(content: string, reasoning: string, toolCalls: ToolCall[]): void {
    this.transcript.push({
      role: "assistant",
      content: content || null,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    })
  }

  recordTool(callId: string, name: string, content: string): void {
    this.transcript.push({ role: "tool", tool_call_id: callId, name, content })
  }

  setStatus(state: "idle" | "running", detail?: string): void {
    this.status = state
    if (state === "running") {
      this.runStartedAt = Date.now()
      this.runCompletion = 0
    } else if (this.runStartedAt) {
      const elapsed = (Date.now() - this.runStartedAt) / 1000
      this.metrics.tps = elapsed > 0 ? this.runCompletion / elapsed : 0
      this.runStartedAt = 0
      this.emitEvent({ type: "metrics", metrics: { ...this.metrics } })
    }
    this.emitEvent({ type: "status", state, detail })
  }

  setUsage(usage: Usage): void {
    this.usage = { ...this.usage, ...usage }
    this.metrics.promptTokens += usage.prompt_tokens ?? 0
    this.metrics.completionTokens += usage.completion_tokens ?? 0
    this.metrics.totalTokens += usage.total_tokens ?? ((usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0))
    this.metrics.cachedTokens += usage.prompt_tokens_details?.cached_tokens ?? 0
    this.metrics.lastPromptTokens = usage.prompt_tokens ?? this.metrics.lastPromptTokens
    this.runCompletion += usage.completion_tokens ?? 0
    if (this.runStartedAt) {
      const elapsed = (Date.now() - this.runStartedAt) / 1000
      this.metrics.tps = elapsed > 0 ? this.runCompletion / elapsed : 0
    }
    this.emitEvent({ type: "usage", usage: this.usage })
    this.emitEvent({ type: "metrics", metrics: { ...this.metrics } })
  }

  fail(message: string): void {
    this.emitEvent({ type: "error", message })
  }

  /** 从快照恢复消息（切换会话 / 分支用）。 */
  restore(messages: UiMessage[], title?: string, metrics?: SessionMetrics): void {
    this.messages = messages.map((message) => ({
      ...message,
      tools: message.tools.map((tool) => ({ ...tool })),
    }))
    this.messageIndex.clear()
    for (const message of this.messages) this.messageIndex.set(message.id, message)
    this.transcript = Session.rebuildTranscript(this.messages)
    if (title) this.title = title
    if (metrics) this.metrics = { ...metrics }
    this.updatedAt = Date.now()
  }

  /** 撤销到指定消息之前，返回被撤回的用户输入（用于回填输入框）。 */
  revertTo(messageId: string): string | null {
    const index = this.messages.findIndex((message) => message.id === messageId)
    if (index < 0) return null
    const target = this.messages[index]
    this.messages = this.messages.slice(0, index)
    this.messageIndex.clear()
    for (const message of this.messages) this.messageIndex.set(message.id, message)
    this.transcript = Session.rebuildTranscript(this.messages)
    if (!this.messages.length) this.title = "新会话"
    this.updatedAt = Date.now()
    return target.role === "user" ? target.content : null
  }

  /** 截取到指定消息（含），用于创建分支会话。 */
  through(messageId: string): UiMessage[] | null {
    const index = this.messages.findIndex((message) => message.id === messageId)
    if (index < 0) return null
    return this.messages.slice(0, index + 1).map((message) => ({
      ...message,
      tools: message.tools.map((tool) => ({ ...tool })),
    }))
  }

  /** 从 UI 消息重建模型 transcript（撤回/分支后保持一致）。 */
  static rebuildTranscript(messages: UiMessage[]): ChatMessage[] {
    const transcript: ChatMessage[] = []
    for (const message of messages) {
      if (message.role === "user") {
        transcript.push({ role: "user", content: message.content })
        continue
      }
      const calls: ToolCall[] = message.tools.map((tool) => ({
        id: tool.callId,
        type: "function",
        function: { name: tool.name, arguments: tool.input || "{}" },
      }))
      transcript.push({
        role: "assistant",
        content: message.content || null,
        ...(calls.length ? { tool_calls: calls } : {}),
      })
      for (const tool of message.tools) {
        transcript.push({ role: "tool", tool_call_id: tool.callId, name: tool.name, content: tool.output ?? "" })
      }
    }
    return transcript
  }

  reset(): void {
    this.messages = []
    this.messageIndex.clear()
    this.transcript = []
    this.usage = {}
    this.metrics = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      cachedTokens: 0,
      lastPromptTokens: 0,
      tps: 0,
    }
    this.title = "新会话"
    this.emitEvent({ type: "reset" })
  }
}
