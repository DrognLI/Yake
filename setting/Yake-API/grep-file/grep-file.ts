// 工具：grep。按正则搜索工作区文本。优先 rg，缺少时回退到内置扫描。

import { execFile } from "node:child_process"
import { readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

const SKIP = new Set(["node_modules", ".git", ".Yake", "__pycache__", ".venv", "dist", "out"])
const MAX_RESULTS = 100
const MAX_FILE_BYTES = 1_000_000

type GrepInput = {
  pattern: string
  path?: string
  glob?: string
  ignore_case?: boolean
  max_results: number
}

function readInput(input: unknown): GrepInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.pattern !== "string" || !record.pattern) throw new Error("pattern 必须是非空字符串")
  const max = typeof record.max_results === "number" ? record.max_results : MAX_RESULTS
  return {
    pattern: record.pattern,
    path: typeof record.path === "string" ? record.path : ".",
    glob: typeof record.glob === "string" ? record.glob : undefined,
    ignore_case: record.ignore_case === true,
    max_results: Math.min(Math.max(1, Math.floor(max)), MAX_RESULTS),
  }
}

function resolveBase(workspace: string, relative: string): { absolute: string; relative: string } {
  const absolute = path.resolve(workspace, relative)
  const rel = path.relative(workspace, absolute)
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`拒绝访问工作区之外的路径：${relative}`)
  return { absolute, relative: rel || "." }
}

function runRg(input: GrepInput, cwd: string): Promise<string[] | null> {
  const args = ["-n", "--no-heading", "--color", "never", "--hidden", "--glob", "!node_modules/**", "--glob", "!.git/**"]
  if (input.ignore_case) args.push("--ignore-case")
  if (input.glob) args.push("--glob", input.glob)
  args.push(input.pattern)

  return new Promise((resolve) => {
    execFile("rg", args, { cwd, maxBuffer: 8_000_000 }, (error, stdout) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") return resolve(null)
      if (error && !stdout) return resolve([])
      resolve(stdout.split("\n").map((line) => line.trimEnd()).filter(Boolean))
    })
  })
}

async function walkGrep(input: GrepInput, base: string): Promise<string[]> {
  let regex: RegExp
  try {
    regex = new RegExp(input.pattern, input.ignore_case ? "i" : "")
  } catch (error) {
    throw new Error(`正则无效：${error instanceof Error ? error.message : String(error)}`)
  }

  const globRegex = input.glob
    ? new RegExp(`^${input.glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`)
    : null

  const results: string[] = []
  const visit = async (dir: string, prefix: string) => {
    if (results.length >= input.max_results) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (results.length >= input.max_results) return
      const relative = `${prefix}${entry.name}`
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name)) continue
        await visit(path.join(dir, entry.name), `${relative}/`)
        continue
      }
      if (!entry.isFile()) continue
      if (globRegex && !globRegex.test(entry.name)) continue
      const absolute = path.join(dir, entry.name)
      const info = await stat(absolute).catch(() => null)
      if (!info || info.size > MAX_FILE_BYTES) continue
      const buffer = await readFile(absolute).catch(() => null)
      if (!buffer || buffer.subarray(0, 4096).includes(0)) continue
      const lines = buffer.toString("utf8").split("\n")
      for (let index = 0; index < lines.length; index++) {
        if (results.length >= input.max_results) return
        if (regex.test(lines[index])) results.push(`${relative}:${index + 1}:${lines[index].trim()}`)
      }
    }
  }
  await visit(base, "")
  return results
}

export const grepFileTool: ToolDefinition = {
  name: "grep",
  description:
    "Search file contents in the workspace with a regular expression. Returns path:line:text. Use glob to restrict file types. Prefer this over shell grep for fast content search.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "正则表达式" },
      path: { type: "string", description: "搜索根目录，默认工作区根" },
      glob: { type: "string", description: "只搜索匹配的文件，如 *.js" },
      ignore_case: { type: "boolean", description: "忽略大小写，默认 false" },
      max_results: { type: "number", description: `最多返回条数，默认 ${MAX_RESULTS}` },
    },
    required: ["pattern"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const { absolute, relative } = resolveBase(context.workspace, input.path ?? ".")
    const lines = (await runRg(input, absolute)) ?? (await walkGrep(input, absolute))
    const unique = [...new Set(lines)].slice(0, input.max_results)
    return {
      title: `${input.pattern} · ${unique.length}`,
      output: unique.length
        ? `${unique.length} 条匹配（根：${relative}）\n${unique.join("\n")}`
        : `没有匹配 ${input.pattern}（根：${relative}）`,
    }
  },
}
