// 工具：edit。对工作区内文件做精确字符串替换。
// 语义参照 opencode 的 edit：先确认唯一匹配，再写入；默认保留 UTF-8 BOM。

import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

const BOM = "﻿"

type EditInput = {
  path: string
  old_string: string
  new_string: string
  replace_all?: boolean
}

function readInput(input: unknown): EditInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.path !== "string" || !record.path.trim()) throw new Error("path 必须是非空字符串")
  if (typeof record.old_string !== "string") throw new Error("old_string 必须是字符串")
  if (typeof record.new_string !== "string") throw new Error("new_string 必须是字符串")
  if (!record.old_string) throw new Error("old_string 不能为空")
  return {
    path: record.path,
    old_string: record.old_string,
    new_string: record.new_string,
    replace_all: record.replace_all === true,
  }
}

function resolveInside(workspace: string, file: string): { absolute: string; relative: string } {
  const absolute = path.resolve(workspace, file)
  const relative = path.relative(workspace, absolute)
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`拒绝修改工作区之外的路径：${file}`)
  }
  return { absolute, relative }
}

function countOccurrences(text: string, needle: string): number {
  let count = 0
  let index = 0
  while (true) {
    const found = text.indexOf(needle, index)
    if (found < 0) break
    count += 1
    index = found + needle.length
  }
  return count
}

export const editFileTool: ToolDefinition = {
  name: "edit",
  description:
    "Replace an exact string in a file inside the workspace. The old string must match uniquely unless replace_all is true. Use write for whole-file rewrites.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "相对工作区的文件路径" },
      old_string: { type: "string", description: "要被替换的原文（必须精确匹配，含缩进）" },
      new_string: { type: "string", description: "替换后的文本" },
      replace_all: { type: "boolean", description: "是否替换所有匹配，默认 false" },
    },
    required: ["path", "old_string", "new_string"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    if (input.old_string === input.new_string) throw new Error("old_string 与 new_string 相同")
    const { absolute, relative } = resolveInside(context.workspace, input.path)

    let current = await readFile(absolute, "utf8")
    const hadBom = current.startsWith(BOM)
    const text = hadBom ? current.slice(1) : current

    const count = countOccurrences(text, input.old_string)
    if (!count) throw new Error(`没有找到匹配：${input.path}`)
    if (count > 1 && !input.replace_all) {
      throw new Error(`匹配到 ${count} 处，请提供更长的上下文，或设置 replace_all=true`)
    }

    const next = input.replace_all
      ? text.split(input.old_string).join(input.new_string)
      : text.replace(input.old_string, input.new_string)

    current = hadBom ? BOM + next : next
    await writeFile(absolute, current, "utf8")

    return {
      title: relative,
      output: `已修改 ${relative}：${count} 处匹配${input.replace_all ? "（全部替换）" : ""}`,
    }
  },
}
