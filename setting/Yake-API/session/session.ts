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

export type SessionEvent =
  | { type: "status"; state: "idle" | "running"; detail?: string }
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
}

export class Session {
  readonly id = randomUUID()
  readonly createdAt = Date.now()
  status: "idle" | "running" = "idle"
  title = "新会话"
  messages: UiMessage[] = []
  transcript: ChatMessage[] = []
  usage: Usage = {}

  private readonly emitEvent: (event: SessionEvent) => void
  private readonly messageIndex = new Map<string, UiMessage>()

  constructor(emit: (event: SessionEvent) => void) {
    this.emitEvent = emit
  }

  snapshot(): SessionSnapshot {
    return { id: this.id, title: this.title, status: this.status, messages: this.messages }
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
    this.emitEvent({ type: "status", state, detail })
  }

  setUsage(usage: Usage): void {
    this.usage = { ...this.usage, ...usage }
    this.emitEvent({ type: "usage", usage: this.usage })
  }

  fail(message: string): void {
    this.emitEvent({ type: "error", message })
  }

  reset(): void {
    this.messages = []
    this.messageIndex.clear()
    this.transcript = []
    this.usage = {}
    this.title = "新会话"
    this.emitEvent({ type: "reset" })
  }
}
