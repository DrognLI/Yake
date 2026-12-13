// 工具：evidence_write。Agent 在分析接口后，把字段、标签、状态写入 .Yake/evidence.json。

import type { ToolDefinition } from "../tool-registry/tool-registry.ts"
import type { EvidenceFieldInput, EvidenceFieldType, EvidenceGroupKind, EvidenceStatus } from "../evidence/evidence.ts"

type WriteInput = {
  api: {
    method: string
    url: string
    path?: string
    name?: string
    sourceFile?: string
    localPath?: string
    status?: EvidenceStatus
    notes?: string
  }
  group: EvidenceGroupKind
  fields: EvidenceFieldInput[]
  notes?: string
}

const STATUS: EvidenceStatus[] = ["todo", "located", "verified"]
const GROUPS: EvidenceGroupKind[] = ["headers", "cookie", "data", "other"]
const TYPES: EvidenceFieldType[] = ["plain", "encrypted", "signature", "timestamp", "device", "business"]

function readInput(input: unknown): WriteInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  const api = record.api as Record<string, unknown> | undefined
  if (!api || typeof api.method !== "string" || typeof api.url !== "string") {
    throw new Error("api.method 与 api.url 必填")
  }
  if (typeof record.group !== "string" || !GROUPS.includes(record.group as EvidenceGroupKind)) {
    throw new Error(`group 只能是 ${GROUPS.join(" / ")}`)
  }
  if (!Array.isArray(record.fields)) throw new Error("fields 必须是数组")

  const fields: EvidenceFieldInput[] = record.fields.map((raw) => {
    const field = raw as Record<string, unknown>
    if (typeof field.key !== "string" || !field.key.trim()) throw new Error("字段缺少 key")
    const value = field.value
    return {
      key: field.key.trim(),
      value: typeof value === "string" ? value : value === undefined ? undefined : JSON.stringify(value),
      type: TYPES.includes(field.type as EvidenceFieldType) ? (field.type as EvidenceFieldType) : undefined,
      tags: Array.isArray(field.tags) ? field.tags.filter((tag): tag is string => typeof tag === "string") : undefined,
      status: STATUS.includes(field.status as EvidenceStatus) ? (field.status as EvidenceStatus) : undefined,
      source: typeof field.source === "string" ? field.source : undefined,
      file: typeof field.file === "string" ? field.file : undefined,
      line: typeof field.line === "number" ? Math.floor(field.line) : undefined,
      search: Array.isArray(field.search) ? field.search.filter((item): item is string => typeof item === "string") : undefined,
    }
  })

  return {
    api: {
      method: api.method,
      url: api.url,
      path: typeof api.path === "string" ? api.path : undefined,
      name: typeof api.name === "string" ? api.name : undefined,
      sourceFile: typeof api.sourceFile === "string" ? api.sourceFile : undefined,
      localPath: typeof api.localPath === "string" ? api.localPath : undefined,
      status: STATUS.includes(api.status as EvidenceStatus) ? (api.status as EvidenceStatus) : undefined,
      notes: typeof api.notes === "string" ? api.notes : undefined,
    },
    group: record.group as EvidenceGroupKind,
    fields,
    notes: typeof record.notes === "string" ? record.notes : undefined,
  }
}

export const evidenceWriteTool: ToolDefinition = {
  name: "evidence_write",
  description:
    "Write or update evidence for an API in the current session's evidence file: fields under headers/cookie/data/other, with type, tags (e.g. 需逆向/已定位/待验证/加密/签名/时间戳/设备指纹/业务参数), status, source, plus file/line/search describing where the parameter is generated. For minified JS, first run js_beautify and set file to the formatted copy, line to the line in that copy, and source to the original file plus byte offset.",
  parameters: {
    type: "object",
    properties: {
      api: {
        type: "object",
        properties: {
          method: { type: "string", description: "HTTP 方法，如 POST" },
          url: { type: "string", description: "实际请求完整地址（含 query；不要只写域名）" },
          path: { type: "string", description: "接口路径，缺省时从 url 解析" },
          name: { type: "string", description: "接口名称/用途" },
          sourceFile: { type: "string", description: "接口所在 JS 文件名" },
          localPath: { type: "string", description: "本地相对路径，如 .Yake/capture/.../app.js" },
          status: { type: "string", enum: ["todo", "located", "verified"] },
          notes: { type: "string" },
        },
        required: ["method", "url"],
      },
      group: { type: "string", enum: ["headers", "cookie", "data", "other"] },
      fields: {
        type: "array",
        items: {
          type: "object",
          properties: {
            key: { type: "string" },
            value: { type: "string" },
            type: {
              type: "string",
              enum: ["plain", "encrypted", "signature", "timestamp", "device", "business"],
            },
            tags: { type: "array", items: { type: "string" } },
            status: { type: "string", enum: ["todo", "located", "verified"] },
            source: { type: "string", description: "证据来源：原文件 + 字符偏移/函数/调用栈；用格式化副本时保留原文件信息" },
            file: { type: "string", description: "生成该参数的文件；压缩 JS 填 js_beautify 的输出副本路径" },
            line: { type: "number", description: "该参数在 file 中的行号；压缩文件填格式化副本行号，不要填原始第 1 行" },
            search: { type: "array", items: { type: "string" }, description: "在文件中搜索可定位生成位置的关键词" },
          },
          required: ["key"],
        },
      },
      notes: { type: "string" },
    },
    required: ["api", "group", "fields"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const data = await context.evidence.writeFields({
      api: input.api,
      group: input.group,
      fields: input.fields,
      notes: input.notes,
    })
    const api = data.apis.find(
      (entry) => entry.url === input.api.url || entry.path === (input.api.path ?? entry.path),
    )
    return {
      title: `${input.api.method} ${api?.path ?? input.api.path ?? input.api.url} · ${input.fields.length} fields`,
      output: JSON.stringify(
        {
          ok: true,
          evidence: context.evidence.file,
          apis: data.apis.length,
          api: api
            ? {
                id: api.id,
                method: api.method,
                path: api.path,
                status: api.status,
                groups: api.groups.map((group) => ({ kind: group.kind, fields: group.fields.length })),
              }
            : null,
        },
        null,
        2,
      ),
    }
  },
}
