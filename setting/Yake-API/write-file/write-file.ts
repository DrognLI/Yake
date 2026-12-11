// 工具：文件写入。移植自 opencode 2.4.5 的 write 工具与 FileWrite 服务语义：
//   - 参数只有 { path, content }
//   - 缺失父目录自动创建
//   - 保留文件已有的 UTF-8 BOM
//   - 返回 Created / Wrote 成功消息
// 参考文件：packages/core/src/tool/plugin/write.ts、packages/core/src/file-write.ts
// 差异：opencode 支持工作区外路径的二次授权；骨架阶段没有权限系统，因此只允许写入工作区内部。

import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

const BOM = "﻿"

type WriteInput = {
  path: string
  content: string
}

function readInput(input: unknown): WriteInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.path !== "string" || !record.path.trim()) throw new Error("path 必须是非空字符串")
  if (typeof record.content !== "string") throw new Error("content 必须是字符串")
  return { path: record.path, content: record.content }
}

function resolveInsideWorkspace(workspace: string, file: string): { absolute: string; resource: string } {
  const absolute = path.resolve(workspace, file)
  const resource = path.relative(workspace, absolute)
  if (!resource || resource.startsWith("..") || path.isAbsolute(resource)) {
    throw new Error(`拒绝写入工作区之外的路径：${file}`)
  }
  return { absolute, resource }
}

async function readOptionalText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8")
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") return null
    throw error
  }
}

// FileMutation.writeTextPreservingBom 的最小移植：已有 BOM 而新内容没有时补回。
function preserveBom(current: string | null, content: string): string {
  if (current?.startsWith(BOM) && !content.startsWith(BOM)) return BOM + content
  return content
}

export const writeFileTool: ToolDefinition = {
  name: "write",
  description:
    "Writes a file to the local filesystem, overwriting if one exists.\n\nMissing parent directories are created automatically.\n\nUse this tool to create new files or overwrite existing files. For partial changes, use the edit tool instead.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path to the file to write to" },
      content: { type: "string", description: "Content to write to the file" },
    },
    required: ["path", "content"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const { absolute, resource } = resolveInsideWorkspace(context.workspace, input.path)

    const current = await readOptionalText(absolute)
    await mkdir(path.dirname(absolute), { recursive: true })
    await writeFile(absolute, preserveBom(current, input.content), "utf8")

    const info = await stat(absolute)
    return {
      title: resource,
      output: `${current === null ? "Created" : "Wrote"} file successfully: ${resource}（${info.size} 字节）`,
    }
  },
}
