// 工具：js_endpoints。扫描本地 JS，提取接口 URL、路径与 fetch/axios 调用候选。
// 参考 LinkFinder（MIT）的提取思路，增加了静态资源过滤、行号与 include/exclude。

import { readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

type EndpointInput = {
  path: string
  include?: string
  exclude?: string
  max?: number
}

type EndpointHit = {
  file: string
  line: number
  kind: "url" | "path" | "call"
  value: string
}

const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"])
const EXTS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".html"])
const MAX_FILE_BYTES = 8 * 1024 * 1024
const STATIC_EXT = /\.(png|jpe?g|gif|webp|svg|ico|css|woff2?|ttf|eot|mp4|mp3|map|txt|pdf)(\?|#|$)/i
const NON_HTTP = /^(data:|blob:|javascript:|about:|mailto:|tel:|chrome:|file:|#)/i

const URL_RE = /(?:https?:)?\/\/[^\s"'`<>\\]+/g
const PATH_RE = /["'`](\/[A-Za-z0-9._~\-/]{2,200}(?:\?[A-Za-z0-9._~\-=&%]{0,300})?)["'`]/g
const CALL_RE = /(?:fetch|axios(?:\.[A-Za-z]+)?)\s*\(\s*["'`]([^"'`\s]{1,300})["'`]/g
const XHR_RE = /\.open\s*\(\s*["'`][A-Za-z]+["'`]\s*,\s*["'`]([^"'`\s]{1,300})["'`]/g

function readInput(input: unknown): EndpointInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.path !== "string" || !record.path.trim()) throw new Error("path 必填")
  return {
    path: record.path.trim(),
    include: typeof record.include === "string" && record.include.trim() ? record.include.trim() : undefined,
    exclude: typeof record.exclude === "string" && record.exclude.trim() ? record.exclude.trim() : undefined,
    max: typeof record.max === "number" ? Math.min(Math.max(1, Math.floor(record.max)), 500) : 200,
  }
}

function compile(value: string | undefined, label: string): RegExp | undefined {
  if (!value) return undefined
  try {
    return new RegExp(value, "i")
  } catch (error) {
    throw new Error(`${label} 不是合法正则：${error instanceof Error ? error.message : String(error)}`)
  }
}

function resolveInside(workspace: string, value: string): string {
  const absolute = path.resolve(workspace, value)
  const relative = path.relative(workspace, absolute)
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`路径必须位于工作区内：${value}`)
  }
  return absolute
}

async function collectFiles(target: string): Promise<string[]> {
  const info = await stat(target)
  if (info.isFile()) return EXTS.has(path.extname(target).toLowerCase()) ? [target] : []
  if (!info.isDirectory()) return []

  const files: string[] = []
  const walk = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isSymbolicLink()) continue
      const absolute = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(absolute)
        continue
      }
      if (entry.isFile() && EXTS.has(path.extname(entry.name).toLowerCase())) files.push(absolute)
    }
  }
  await walk(target)
  return files
}

function lineAt(text: string, index: number): number {
  let line = 1
  for (let cursor = 0; cursor < index; cursor++) {
    if (text.charCodeAt(cursor) === 10) line++
  }
  return line
}

function clean(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/[.;:,)\]}]+$/g, "")
    .trim()
}

function isNoise(value: string): boolean {
  if (value.length < 3 || value.length > 500) return true
  if (NON_HTTP.test(value)) return true
  if (STATIC_EXT.test(value)) return true
  if (/\$\{|\{\{|%s|%d|example\.com|localhost|127\.0\.0\.1/i.test(value)) return true
  if (value === "/" || value === "//") return true
  if (/^\/\/[^/]+\/?$/.test(value)) return true
  return false
}

function extract(text: string, file: string, include?: RegExp, exclude?: RegExp): EndpointHit[] {
  const hits: EndpointHit[] = []
  const seen = new Set<string>()

  const add = (raw: string, kind: EndpointHit["kind"], index: number) => {
    const value = clean(raw)
    if (kind === "path" && value.startsWith("//")) return
    if (isNoise(value)) return
    if (include && !include.test(value)) return
    if (exclude && exclude.test(value)) return
    const key = `${file}\0${kind}\0${value}`
    if (seen.has(key)) return
    seen.add(key)
    hits.push({ file, line: lineAt(text, index), kind, value })
  }

  for (const match of text.matchAll(URL_RE)) add(match[0], "url", match.index ?? 0)
  for (const match of text.matchAll(PATH_RE)) add(match[1], "path", (match.index ?? 0) + 1)
  for (const match of text.matchAll(CALL_RE)) add(match[1], "call", (match.index ?? 0) + 1)
  for (const match of text.matchAll(XHR_RE)) add(match[1], "call", (match.index ?? 0) + 1)
  return hits
}

export const jsEndpointsTool: ToolDefinition = {
  name: "js_endpoints",
  description:
    "Scan local JS/HTML files for endpoint candidates: full URLs, quoted absolute paths, and fetch/axios/.open calls. Filters static assets and noise. Use after pulling scripts to find interfaces that the page did not trigger.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "工作区内的 JS 文件或目录，如 .Yake/capture" },
      include: { type: "string", description: "只保留值匹配该正则的候选" },
      exclude: { type: "string", description: "排除值匹配该正则的候选" },
      max: { type: "number", description: "最多返回条数，默认 200，最大 500" },
    },
    required: ["path"],
    additionalProperties: false,
  },
  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const include = compile(input.include, "include")
    const exclude = compile(input.exclude, "exclude")
    const target = resolveInside(context.workspace, input.path)
    const files = await collectFiles(target)
    if (!files.length) throw new Error(`没有找到可扫描的 JS/HTML：${input.path}`)

    const max = input.max ?? 200
    const hits: EndpointHit[] = []
    let scanned = 0
    for (const file of files) {
      const info = await stat(file)
      if (info.size > MAX_FILE_BYTES) continue
      const buffer = await readFile(file)
      if (buffer.subarray(0, 1024).includes(0)) continue
      const text = buffer.toString("utf8")
      scanned++
      for (const hit of extract(text, path.relative(context.workspace, file), include, exclude)) {
        hits.push(hit)
        if (hits.length >= max) break
      }
      if (hits.length >= max) break
    }

    const summary = {
      ok: true,
      path: input.path,
      files: scanned,
      count: hits.length,
      truncated: hits.length >= max,
      endpoints: hits,
    }
    return {
      title: `js_endpoints ${hits.length} 条 · ${scanned} 文件`,
      output: JSON.stringify(summary, null, 2),
    }
  },
}
