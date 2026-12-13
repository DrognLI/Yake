// Agent 主循环：请求模型 -> 累积文本/工具调用 -> 执行工具 -> 回灌 -> 继续请求。
// 骨架阶段只支持本地工具；provider 原生执行的工具留待扩展。

import type { ChatMessage, Provider, ToolCall } from "../provider/provider.ts"
import type { RuntimeConfig } from "../config/config.ts"
import type { Session } from "../session/session.ts"
import type { ToolRegistry } from "../tool-registry/tool-registry.ts"
import type { EvidenceStore } from "../evidence/evidence.ts"

export type AgentDeps = {
  getSession: () => Session
  getEvidence: (sessionId: string) => EvidenceStore
  registry: ToolRegistry
  getRuntime: () => RuntimeConfig
  getProvider: () => Provider
  getSystemMessages: (runtime: RuntimeConfig, userText: string) => ChatMessage[] | Promise<ChatMessage[]>
  getMaxSteps: () => number
}

type ToolCallDraft = {
  id?: string
  name?: string
  arguments: string
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

// 长会话里每一步都会重发全部历史；旧工具输出保留全文会让上下文线性膨胀。
// 最近 6 条工具结果保持完整，更早的只留开头，关键结论应在助手消息里复述。
const KEEP_FULL_TOOL_MESSAGES = 6
const COMPACT_TOOL_CHARS = 1_200

function compactTranscript(messages: ChatMessage[]): ChatMessage[] {
  let seen = 0
  const result = [...messages]
  for (let index = result.length - 1; index >= 0; index--) {
    const message = result[index]
    if (message.role !== "tool") continue
    seen++
    if (seen <= KEEP_FULL_TOOL_MESSAGES) continue
    const content = message.content ?? ""
    if (content.length <= COMPACT_TOOL_CHARS) continue
    result[index] = {
      ...message,
      content: `${content.slice(0, COMPACT_TOOL_CHARS)}\n…[历史工具输出已压缩：原始 ${content.length} 字符]`,
    }
  }
  return result
}

export class AgentLoop {
  private controller: AbortController | null = null
  private readonly deps: AgentDeps

  constructor(deps: AgentDeps) {
    this.deps = deps
  }

  get running(): boolean {
    return this.controller !== null
  }

  stop(): void {
    this.controller?.abort(new Error("用户停止了本轮任务"))
  }

  async run(text: string): Promise<void> {
    const { registry } = this.deps
    const session = this.deps.getSession()

    if (this.controller) {
      session.fail("上一轮仍在运行，请先停止或等待完成。")
      return
    }

    const controller = new AbortController()
    this.controller = controller
    session.setStatus("running")
    session.addUser(text)

    try {
      const runtime = this.deps.getRuntime()
      const provider = this.deps.getProvider()

      if (!provider.ready) {
        const messageId = session.startAssistant()
        const hint = `当前模型未配置 API 密钥（环境变量 ${runtime.apiKeyEnv || "OPENCODE_GO_API_KEY"}）。配置后重启 Yake 即可对话。`
        session.appendText(messageId, hint)
        session.recordAssistant(hint, "", [])
        return
      }

      const systemMessages = await this.deps.getSystemMessages(runtime, text)
      const tools = registry.toChatTools()
      const maxSteps = Math.max(1, this.deps.getMaxSteps())
      let completed = false

      for (let step = 0; step < maxSteps; step++) {
        if (controller.signal.aborted) break

        const messageId = session.startAssistant()
        const drafts = new Map<number, ToolCallDraft>()
        let content = ""
        let reasoning = ""
        let finishReason: string | null = null

        for await (const delta of provider.stream([...systemMessages, ...compactTranscript(session.transcript)], tools, {
          signal: controller.signal,
          sessionId: session.id,
        })) {
          if (delta.type === "text") {
            content += delta.text
            session.appendText(messageId, delta.text)
            continue
          }
          if (delta.type === "reasoning") {
            reasoning += delta.text
            session.appendReasoning(messageId, delta.text)
            continue
          }
          if (delta.type === "usage") {
            session.setUsage(delta.usage)
            continue
          }
          if (delta.type === "finish") {
            finishReason = delta.reason
            continue
          }
          if (delta.type === "tool-call") {
            const draft = drafts.get(delta.index) ?? { arguments: "" }
            if (delta.id) draft.id = delta.id
            if (delta.name) draft.name = delta.name
            if (delta.arguments) draft.arguments += delta.arguments
            drafts.set(delta.index, draft)
          }
        }

        const toolCalls: ToolCall[] = [...drafts.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([index, draft]) => ({
            id: draft.id ?? `call_${step}_${index}`,
            type: "function" as const,
            function: { name: draft.name ?? "unknown_tool", arguments: draft.arguments || "{}" },
          }))

        session.recordAssistant(content, reasoning, toolCalls)

        if (!toolCalls.length) {
          completed = true
          if (finishReason === "length") session.fail("模型输出被长度限制截断，可调大 max_output_tokens。")
          break
        }

        for (const call of toolCalls) {
          if (controller.signal.aborted) break
          session.toolStart(messageId, call.id, call.function.name, call.function.arguments)
          const result = await registry.execute(call.function.name, call.function.arguments, {
            workspace: runtime.workspace,
            sessionId: session.id,
            signal: controller.signal,
            evidence: this.deps.getEvidence(session.id),
          })
          session.toolEnd(messageId, call.id, result.ok ? "ok" : "error", result.output, result.durationMs)
          session.recordTool(call.id, call.function.name, result.output)
        }
      }

      if (!completed && !controller.signal.aborted) {
        session.fail(`已达到最大步数 ${maxSteps}，本轮终止。`)
      }
    } catch (error) {
      if (controller.signal.aborted) {
        session.setStatus("idle", "已停止")
      } else {
        session.fail(describeError(error))
      }
    } finally {
      this.controller = null
      if (session.status === "running") session.setStatus("idle")
    }
  }
}
