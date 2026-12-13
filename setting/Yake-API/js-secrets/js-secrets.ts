// 工具：js_secrets。扫描本地 JS，找硬编码的 key/token/salt/证书等敏感常量。
// 参考 SecretFinder 的用法，但正则与输出为独立实现，不复制其 GPL 代码。

import { readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

type SecretInput = {
  path: string
  max?: number
  minLength?: number
}

type SecretHit = {
  file: string
  line: number
  kind: string
  key: string
  value: string
}

const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"])
const EXTS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".html", ".json"])
const MAX_FILE_BYTES = 8 * 1024 * 1024

const ASSIGN_RE =
  /(?:api[_-]?key|apikey|access[_-]?key(?:id)?|secret[_-]?key|app[_-]?secret|client[_-]?secret|sign[_-]?key|hmac[_-]?key|aes[_-]?key|encrypt[_-]?key|private[_-]?key|password|passwd|pwd|salt|iv)\s*[:=]\s*["'`]([^"'`]{8,300})["'`]/gi
const TOKEN_RE = /(?:token|authorization)\s*[:=]\s*["'`]([^"'`]{8,300})["'`]/gi
const AWS_RE = /(AKIA[0-9A-Z]{16})/g
const JWT_RE = /(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g
const PEM_RE = /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/g

const PLACEHOLDER = /^(x{4,}|\*{4,}|your[_-]|<[^>]+>|\$\{|undefined|null|none|changeme|example)/i

function readInput(input: unknown): SecretInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.path !== "string" || !record.path.trim()) throw new Error("path 必填")
  return {
    path: record.path.trim(),
    max: typeof record.max === "number" ? Math.min(Math.max(1, Math.floor(record.max)), 300) : 100,
    minLength: typeof record.minLength === "number" ? Math.min(Math.max(4, Math.floor(record.minLength)), 64) : 8,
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

function normalizeKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
}

function clip(value: string, max = 200): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function extract(text: string, file: string, input: SecretInput): SecretHit[] {
  const hits: SecretHit[] = []
  const seen = new Set<string>()

  const add = (kind: string, key: string, rawValue: string, index: number) => {
    const value = rawValue.trim()
    if (value.length < (input.minLength ?? 8) || PLACEHOLDER.test(value)) return
    if (value.includes("${") || /^[.\/]/.test(value)) return
    const identity = `${file}\0${kind}\0${value}`
    if (seen.has(identity)) return
    seen.add(identity)
    hits.push({ file, line: lineAt(text, index), kind, key: normalizeKey(key), value: clip(value) })
  }

  for (const match of text.matchAll(ASSIGN_RE)) {
    add("assign", match[0].split(/[:=]/)[0] ?? "secret", match[1], match.index ?? 0)
  }
  for (const match of text.matchAll(TOKEN_RE)) {
    add("token", match[0].split(/[:=]/)[0] ?? "token", match[1], match.index ?? 0)
  }
  for (const match of text.matchAll(AWS_RE)) add("aws", "access_key_id", match[1], match.index ?? 0)
  for (const match of text.matchAll(JWT_RE)) add("jwt", "jwt", match[1], match.index ?? 0)
  for (const match of text.matchAll(PEM_RE)) add("pem", "private_key", match[1], match.index ?? 0)
  return hits
}

export const jsSecretsTool: ToolDefinition = {
  name: "js_secrets",
  description:
    "Scan local JS/JSON for hardcoded secrets: api keys, tokens, salts, IVs, private keys and JWT. Use it to find signing keys or credentials before deeper reversing. Values are local-only and clipped.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "工作区内的 JS/JSON 文件或目录" },
      max: { type: "number", description: "最多返回条数，默认 100，最大 300" },
      minLength: { type: "number", description: "值的最小长度，默认 8" },
    },
    required: ["path"],
    additionalProperties: false,
  },
  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const target = resolveInside(context.workspace, input.path)
    const files = await collectFiles(target)
    if (!files.length) throw new Error(`没有找到可扫描的 JS/JSON：${input.path}`)

    const hits: SecretHit[] = []
    let scanned = 0
    for (const file of files) {
      const info = await stat(file)
      if (info.size > MAX_FILE_BYTES) continue
      const buffer = await readFile(file)
      if (buffer.subarray(0, 1024).includes(0)) continue
      const text = buffer.toString("utf8")
      scanned++
      for (const hit of extract(text, path.relative(context.workspace, file), input)) {
        hits.push(hit)
        if (hits.length >= (input.max ?? 100)) break
      }
      if (hits.length >= (input.max ?? 100)) break
    }

    const summary = {
      ok: true,
      path: input.path,
      files: scanned,
      count: hits.length,
      truncated: hits.length >= (input.max ?? 100),
      secrets: hits,
    }
    return {
      title: `js_secrets ${hits.length} 条 · ${scanned} 文件`,
      output: JSON.stringify(summary, null, 2),
    }
  },
}
