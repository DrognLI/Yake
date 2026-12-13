// 工具：js_beautify。调用系统 js-beautify 把压缩/单行 JS 格式化到工作区，便于定位。
// 参考 beautify-web/js-beautify；原始文件不改，输出单独文件。

import { execFile } from "node:child_process"
import { access, readFile, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

type BeautifyInput = {
  path: string
  out?: string
  indent?: number
  overwrite?: boolean
}

const run = promisify(execFile)
const MAX_FILE_BYTES = 32 * 1024 * 1024

function readInput(input: unknown): BeautifyInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.path !== "string" || !record.path.trim()) throw new Error("path 必填")
  return {
    path: record.path.trim(),
    out: typeof record.out === "string" && record.out.trim() ? record.out.trim() : undefined,
    indent: typeof record.indent === "number" ? Math.min(Math.max(1, Math.floor(record.indent)), 8) : 2,
    overwrite: record.overwrite === true,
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

async function findBinary(): Promise<string> {
  const candidates = [
    process.env.JS_BEAUTIFY_BIN,
    "js-beautify",
    path.join(os.homedir(), ".local", "bin", "js-beautify"),
    "/usr/local/bin/js-beautify",
    "/usr/bin/js-beautify",
  ].filter((value): value is string => Boolean(value))

  for (const candidate of candidates) {
    if (candidate.includes(path.sep)) {
      try {
        await access(candidate)
      } catch {
        continue
      }
    }
    try {
      await run(candidate, ["--version"], { timeout: 10_000 })
      return candidate
    } catch {
      // 尝试下一个
    }
  }
  throw new Error("未找到 js-beautify。安装：npm i -g js-beautify，或 pip install jsbeautifier，并设置 JS_BEAUTIFY_BIN")
}

function defaultOut(source: string): string {
  const ext = path.extname(source) || ".js"
  const base = source.slice(0, source.length - ext.length)
  return `${base}.pretty${ext}`
}

export const jsBeautifyTool: ToolDefinition = {
  name: "js_beautify",
  description:
    "Format a local JS file with the system js-beautify CLI and write the result inside the workspace. Original file is untouched unless overwrite=true. Use it before reading minified scripts: locate in the formatted copy, then write evidence file=<out>, line=<line in out>, and keep the original path/offset in source.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "工作区内的 JS 文件" },
      out: { type: "string", description: "输出文件，默认 <name>.pretty.js" },
      indent: { type: "number", description: "缩进空格数，默认 2" },
      overwrite: { type: "boolean", description: "输出已存在时是否覆盖，默认 false" },
    },
    required: ["path"],
    additionalProperties: false,
  },
  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const source = resolveInside(context.workspace, input.path)
    const info = await stat(source)
    if (!info.isFile()) throw new Error(`不是文件：${input.path}`)
    if (info.size > MAX_FILE_BYTES) throw new Error(`文件过大（>${MAX_FILE_BYTES} 字节）：${input.path}`)

    const out = resolveInside(context.workspace, input.out ?? defaultOut(source))
    if (out === source) throw new Error("输出不能覆盖输入；请换 out，或设置 overwrite=true 并确认")
    try {
      await access(out)
      if (!input.overwrite) throw new Error(`输出已存在：${path.relative(context.workspace, out)}（overwrite=true 可覆盖）`)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("输出已存在")) throw error
    }

    const binary = await findBinary()
    const before = (await readFile(source, "utf8")).split("\n").length
    const { stdout } = await run(
      binary,
      ["--indent-size", String(input.indent ?? 2), source],
      { maxBuffer: 64 * 1024 * 1024, timeout: 60_000, encoding: "utf8" },
    )
    if (!stdout.trim()) throw new Error("js-beautify 没有输出，检查源文件是否为空或语法损坏")

    await writeFile(out, stdout, "utf8")
    const after = stdout.split("\n").length
    return {
      title: `beautify ${path.basename(source)} → ${path.basename(out)}`,
      output: JSON.stringify(
        {
          ok: true,
          source: path.relative(context.workspace, source),
          out: path.relative(context.workspace, out),
          beforeLines: before,
          afterLines: after,
          bytes: Buffer.byteLength(stdout),
          binary,
          note: "定位时 evidence.file 写 out，evidence.line 写格式化副本行号；source 保留原文件与字节偏移。",
        },
        null,
        2,
      ),
    }
  },
}
