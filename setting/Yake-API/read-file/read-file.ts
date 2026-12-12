// 工具：read。读取工作区内文本文件，按行号返回；支持 offset/limit。
// 语义参照 opencode 的 read：默认 2000 行，超大文件拒绝。

import { readFile, stat } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

const MAX_BYTES = 5_000_000
const MAX_LINES = 2000

type ReadInput = { path: string; offset?: number; limit?: number }

function readInput(input: unknown): ReadInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.path !== "string" || !record.path.trim()) throw new Error("path 必须是非空字符串")
  const offset = typeof record.offset === "number" ? Math.max(1, Math.floor(record.offset)) : 1
  const limit = typeof record.limit === "number" ? Math.min(Math.max(1, Math.floor(record.limit)), MAX_LINES) : MAX_LINES
  return { path: record.path, offset, limit }
}

function resolveInside(workspace: string, file: string): { absolute: string; relative: string } {
  const absolute = path.resolve(workspace, file)
  const relative = path.relative(workspace, absolute)
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`拒绝读取工作区之外的路径：${file}`)
  }
  return { absolute, relative }
}

export const readFileTool: ToolDefinition = {
  name: "read",
  description:
    "Read a text file inside the workspace and return it with line numbers. Use offset/limit for large files. Defaults to 2000 lines and rejects files over 5 MB or binary content.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "相对工作区的文件路径" },
      offset: { type: "number", description: "起始行号，从 1 开始，默认 1" },
      limit: { type: "number", description: `最多读取行数，默认 ${MAX_LINES}` },
    },
    required: ["path"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const { absolute, relative } = resolveInside(context.workspace, input.path)
    const info = await stat(absolute)
    if (!info.isFile()) throw new Error(`不是文件：${input.path}`)
    if (info.size > MAX_BYTES) throw new Error(`文件过大（${info.size} 字节），超过 ${MAX_BYTES}`)

    const buffer = await readFile(absolute)
    if (buffer.subarray(0, 8192).includes(0)) throw new Error("看起来是二进制文件，请用 shell 处理")

    const lines = buffer.toString("utf8").split("\n")
    const start = Math.min(input.offset ?? 1, Math.max(1, lines.length))
    const end = Math.min(start + (input.limit ?? MAX_LINES) - 1, lines.length)
    const body = lines
      .slice(start - 1, end)
      .map((line, index) => `${String(start + index).padStart(6)}│ ${line}`)
      .join("\n")

    return {
      title: `${relative} · ${start}-${end}/${lines.length}`,
      output: `${relative}（第 ${start}-${end} 行，共 ${lines.length} 行）\n${body}`,
    }
  },
}
