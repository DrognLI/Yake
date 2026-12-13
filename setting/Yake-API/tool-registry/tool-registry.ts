// 工具注册表：保存工具定义、转换成模型可用的 function schema、统一执行与超时控制。

import type { ChatTool } from "../provider/provider.ts"
import type { EvidenceStore } from "../evidence/evidence.ts"

export type ToolContext = {
  workspace: string
  sessionId: string
  signal: AbortSignal
  evidence: EvidenceStore
}

export type ToolResult = {
  output: string
  title?: string
}

export type ToolDefinition = {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute: (input: unknown, context: ToolContext) => Promise<ToolResult>
}

export type ToolExecution = {
  ok: boolean
  output: string
  title?: string
  durationMs: number
}

export class ToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ToolError"
  }
}

const TOOL_TIMEOUT_MS = 120_000
const MAX_OUTPUT_CHARS = 32_000

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

// 单次工具输出直接进 transcript；不截断会让一次 list/search 撑爆后续每一步的上下文。
function clipOutput(output: string): string {
  if (output.length <= MAX_OUTPUT_CHARS) return output
  return `${output.slice(0, MAX_OUTPUT_CHARS)}\n…[工具输出已截断：原始 ${output.length} 字符，仅显示前 ${MAX_OUTPUT_CHARS}；请加过滤条件或缩小范围]`
}

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>()

  register(tool: ToolDefinition): this {
    this.tools.set(tool.name, tool)
    return this
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()]
  }

  names(): string[] {
    return this.list().map((tool) => tool.name)
  }

  toChatTools(): ChatTool[] {
    return this.list().map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }))
  }

  async execute(name: string, rawArguments: string, context: ToolContext): Promise<ToolExecution> {
    const startedAt = performance.now()
    const duration = () => Math.round(performance.now() - startedAt)

    const tool = this.tools.get(name)
    if (!tool) return { ok: false, output: `未知工具：${name}`, durationMs: duration() }

    let input: unknown
    try {
      input = JSON.parse(rawArguments || "{}")
    } catch (error) {
      return { ok: false, output: `工具参数不是合法 JSON：${describeError(error)}`, durationMs: duration() }
    }

    const controller = new AbortController()
    const abort = () => controller.abort(context.signal.reason)
    if (context.signal.aborted) abort()
    context.signal.addEventListener("abort", abort, { once: true })
    const timer = setTimeout(() => controller.abort(new ToolError(`工具执行超时（${TOOL_TIMEOUT_MS / 1000}s）`)), TOOL_TIMEOUT_MS)

    try {
      const result = await tool.execute(input, { ...context, signal: controller.signal })
      return { ok: true, output: clipOutput(result.output), title: result.title, durationMs: duration() }
    } catch (error) {
      if (controller.signal.aborted && !context.signal.aborted) {
        return { ok: false, output: clipOutput(`工具已中止：${describeError(controller.signal.reason)}`), durationMs: duration() }
      }
      return { ok: false, output: clipOutput(`工具执行失败：${describeError(error)}`), durationMs: duration() }
    } finally {
      clearTimeout(timer)
      context.signal.removeEventListener("abort", abort)
    }
  }
}
