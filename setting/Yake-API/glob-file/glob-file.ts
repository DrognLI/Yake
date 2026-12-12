// 工具：glob。按模式列出工作区内文件。优先用 rg，缺少时回退到内置遍历。

import { execFile } from "node:child_process"
import { readdir } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

const SKIP = new Set(["node_modules", ".git", ".Yake", "__pycache__", ".venv", "dist", "out"])
const MAX_RESULTS = 200

type GlobInput = { pattern: string; path?: string }

function readInput(input: unknown): GlobInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.pattern !== "string" || !record.pattern.trim()) throw new Error("pattern 必须是非空字符串")
  return { pattern: record.pattern.trim(), path: typeof record.path === "string" ? record.path : "." }
}

function resolveBase(workspace: string, relative: string): { absolute: string; relative: string } {
  const absolute = path.resolve(workspace, relative)
  const rel = path.relative(workspace, absolute)
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`拒绝访问工作区之外的路径：${relative}`)
  return { absolute, relative: rel || "." }
}

function globToRegExp(pattern: string): RegExp {
  let out = "^"
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]
    if (char === "*") {
      if (pattern[index + 1] === "*") {
        index += 1
        if (pattern[index + 1] === "/") {
          index += 1
          out += "(?:.*/)?"
        } else {
          out += ".*"
        }
      } else {
        out += "[^/]*"
      }
      continue
    }
    if (char === "?") {
      out += "[^/]"
      continue
    }
    if ("\\^$+?.()|{}[]".includes(char)) out += `\\${char}`
    else out += char
  }
  return new RegExp(`${out}$`)
}

function runRg(pattern: string, cwd: string): Promise<string[] | null> {
  return new Promise((resolve) => {
    execFile(
      "rg",
      ["--files", "--hidden", "--glob", pattern, "--glob", "!node_modules/**", "--glob", "!.git/**"],
      { cwd, maxBuffer: 4_000_000 },
      (error, stdout) => {
        if (error && (error as NodeJS.ErrnoException).code === "ENOENT") return resolve(null)
        if (error) return resolve([])
        resolve(stdout.split("\n").map((line) => line.trim()).filter(Boolean))
      },
    )
  })
}

async function walk(base: string, matcher: RegExp): Promise<string[]> {
  const results: string[] = []
  const visit = async (dir: string, prefix: string) => {
    if (results.length >= MAX_RESULTS) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (results.length >= MAX_RESULTS) return
      if (entry.name.startsWith(".") && entry.name !== ".Yake") continue
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name)) continue
        await visit(path.join(dir, entry.name), `${prefix}${entry.name}/`)
        continue
      }
      if (!entry.isFile()) continue
      const relative = `${prefix}${entry.name}`
      if (matcher.test(relative)) results.push(relative)
    }
  }
  await visit(base, "")
  return results
}

export const globFileTool: ToolDefinition = {
  name: "glob",
  description:
    "List files in the workspace matching a glob pattern (e.g. **/*.js, src/**/*.ts). Skips node_modules/.git by default. Prefer this over shell find when you only need a file list.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "glob 模式，如 **/*.js" },
      path: { type: "string", description: "搜索根目录，默认工作区根" },
    },
    required: ["pattern"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const { absolute, relative } = resolveBase(context.workspace, input.path ?? ".")
    const matched = await runRg(input.pattern, absolute)
    const files = matched ?? (await walk(absolute, globToRegExp(input.pattern)))
    const unique = [...new Set(files)].sort().slice(0, MAX_RESULTS)
    const base = relative === "." ? "" : `${relative.replace(/\/+$/, "")}/`
    return {
      title: `${input.pattern} · ${unique.length}`,
      output: unique.length
        ? `${unique.length} 个文件（根：${relative}）\n${unique.map((file) => base + file).join("\n")}`
        : `没有匹配 ${input.pattern} 的文件（根：${relative}）`,
    }
  },
}
