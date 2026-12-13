// 证据链存储：工作区 .Yake/evidence.json。
// Agent 在逆向过程中写入接口、分组与字段；控制台左栏读取并渲染。

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"

export type EvidenceStatus = "todo" | "located" | "verified"
export type EvidenceFieldType = "plain" | "encrypted" | "signature" | "timestamp" | "device" | "business"
export type EvidenceGroupKind = "headers" | "cookie" | "data" | "other"

export type EvidenceFieldInput = {
  key: string
  value?: string
  type?: EvidenceFieldType
  tags?: string[]
  status?: EvidenceStatus
  source?: string
  /** 生成该参数的文件路径 */
  file?: string
  /** 大致行号 */
  line?: number
  /** 在文件中搜索这些词可定位生成位置 */
  search?: string[]
}

export type EvidenceField = {
  key: string
  value: string
  type?: EvidenceFieldType
  tags: string[]
  status: EvidenceStatus
  source?: string
  file?: string
  line?: number
  search?: string[]
}

export type EvidenceGroup = {
  kind: EvidenceGroupKind
  fields: EvidenceField[]
}

export type EvidenceApiInput = {
  method: string
  url: string
  path?: string
  name?: string
  sourceFile?: string
  localPath?: string
  status?: EvidenceStatus
  notes?: string
  groups?: Array<{ kind: EvidenceGroupKind; fields?: EvidenceFieldInput[] }>
}

export type EvidenceApi = {
  id: string
  method: string
  url: string
  path: string
  name?: string
  sourceFile?: string
  localPath?: string
  status: EvidenceStatus
  notes?: string
  groups: EvidenceGroup[]
  updatedAt: number
}

export type EvidenceFile = {
  version: 1
  updatedAt: number
  apis: EvidenceApi[]
}

export type EvidenceStore = {
  file: string
  snapshot: () => EvidenceFile
  load: () => Promise<EvidenceFile>
  save: () => Promise<void>
  upsertApis: (inputs: EvidenceApiInput[]) => Promise<EvidenceFile>
  replace: (data: EvidenceFile) => Promise<EvidenceFile>
  remove: () => Promise<void>
  writeFields: (input: {
    api: Omit<EvidenceApiInput, "groups">
    group: EvidenceGroupKind
    fields: EvidenceFieldInput[]
    notes?: string
  }) => Promise<EvidenceFile>
  subscribe: (listener: (data: EvidenceFile) => void) => () => void
}

const GROUP_ORDER: EvidenceGroupKind[] = ["headers", "cookie", "data", "other"]

// 根路径接口（如 api.m.jd.com/?functionId=...）只取 pathname 会全部并成一条。
// 优先用稳定的业务参数做身份，避免把时间戳/签名/分页参数带进 id。
const ID_PARAM_KEYS = ["functionId", "function_id", "action", "method", "service", "api", "cmd", "op", "endpoint"]

export function evidencePathFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const base = parsed.pathname || "/"
    const pairs = ID_PARAM_KEYS.flatMap((key) => {
      const value = parsed.searchParams.get(key)
      return value ? [[key, value] as [string, string]] : []
    })
    if (!pairs.length) return base
    const query = new URLSearchParams(pairs).toString()
    return `${base}?${query}`
  } catch {
    return url
  }
}

function safePath(url: string): string {
  return evidencePathFromUrl(url)
}

export function evidenceApiId(method: string, apiPath: string): string {
  return `${method.toUpperCase()} ${apiPath}`
}

function emptyFile(): EvidenceFile {
  return { version: 1, updatedAt: Date.now(), apis: [] }
}

function normalizeFile(raw: unknown): EvidenceFile {
  if (!raw || typeof raw !== "object") return emptyFile()
  const record = raw as Partial<EvidenceFile>
  const apis = Array.isArray(record.apis) ? (record.apis as EvidenceApi[]) : []
  return {
    version: 1,
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : Date.now(),
    apis: apis
      .filter((api) => api && typeof api.id === "string" && Array.isArray(api.groups))
      .map((api) => ({
        ...api,
        status: api.status ?? "todo",
        groups: api.groups.map((group) => ({
          ...group,
          fields: (group.fields ?? []).map((field) => ({
            ...field,
            value: field.value ?? "",
            tags: field.tags ?? [],
            status: field.status ?? "todo",
          })),
        })),
      })),
  }
}

function mergeField(existing: EvidenceField | undefined, input: EvidenceFieldInput): EvidenceField {
  return {
    key: input.key,
    value: input.value ?? existing?.value ?? "",
    type: input.type ?? existing?.type,
    tags: input.tags ? [...new Set([...(existing?.tags ?? []), ...input.tags])] : (existing?.tags ?? []),
    status: input.status ?? existing?.status ?? "todo",
    source: input.source ?? existing?.source,
    file: input.file ?? existing?.file,
    line: input.line ?? existing?.line,
    search: input.search ?? existing?.search,
  }
}

function mergeGroups(existing: EvidenceGroup[], inputs: NonNullable<EvidenceApiInput["groups"]>): EvidenceGroup[] {
  const map = new Map<EvidenceGroupKind, Map<string, EvidenceField>>()
  for (const kind of GROUP_ORDER) map.set(kind, new Map())
  for (const group of existing) {
    const bucket = map.get(group.kind) ?? new Map()
    for (const field of group.fields) bucket.set(field.key, field)
    map.set(group.kind, bucket)
  }
  for (const group of inputs) {
    const bucket = map.get(group.kind) ?? new Map()
    for (const field of group.fields ?? []) {
      if (!field?.key) continue
      bucket.set(field.key, mergeField(bucket.get(field.key), field))
    }
    map.set(group.kind, bucket)
  }
  return GROUP_ORDER.filter((kind) => (map.get(kind)?.size ?? 0) > 0).map((kind) => ({
    kind,
    fields: [...(map.get(kind)?.values() ?? [])],
  }))
}

export function createEvidenceStore(workspace: string, sessionId?: string): EvidenceStore {
  // 证据与会话绑定：.Yake/evidence/<sessionId>.json；不传 sessionId 时退回旧路径。
  const file = sessionId
    ? path.join(workspace, ".Yake", "evidence", `${sessionId}.json`)
    : path.join(workspace, ".Yake", "evidence.json")
  let data: EvidenceFile = emptyFile()
  const listeners = new Set<(value: EvidenceFile) => void>()

  const notify = () => {
    for (const listener of listeners) listener(data)
  }

  const save = async () => {
    data.updatedAt = Date.now()
    await mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8")
    await rename(tmp, file)
    notify()
  }

  return {
    file,
    snapshot: () => data,

    async load() {
      await mkdir(path.dirname(file), { recursive: true })
      try {
        data = normalizeFile(JSON.parse(await readFile(file, "utf8")))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          // 损坏时从空证据开始，不阻塞启动。
          data = emptyFile()
        } else {
          data = emptyFile()
          await save()
        }
      }
      return data
    },

    save,

    async replace(next) {
      data = normalizeFile(next)
      await save()
      return data
    },

    async remove() {
      try {
        await rm(file, { force: true })
      } catch {
        // ignore
      }
      data = emptyFile()
      notify()
    },

    async upsertApis(inputs) {
      for (const input of inputs) {
        // Agent 常把根路径写成 "/"，会把 /?functionId=... 这类接口并成一条；
        // 只有显式给了非根路径才信 input.path。
        const apiPath = input.path && input.path !== "/" ? input.path : safePath(input.url)
        const id = evidenceApiId(input.method, apiPath)
        const index = data.apis.findIndex((api) => api.id === id)
        const existing = index >= 0 ? data.apis[index] : undefined
        const merged: EvidenceApi = {
          id,
          method: input.method.toUpperCase(),
          url: input.url,
          path: apiPath,
          name: input.name ?? existing?.name,
          sourceFile: input.sourceFile ?? existing?.sourceFile,
          localPath: input.localPath ?? existing?.localPath,
          status: input.status ?? existing?.status ?? "todo",
          notes: input.notes ?? existing?.notes,
          groups: mergeGroups(existing?.groups ?? [], input.groups ?? []),
          updatedAt: Date.now(),
        }
        if (index >= 0) data.apis[index] = merged
        else data.apis.push(merged)
      }
      await save()
      return data
    },

    async writeFields(input) {
      return this.upsertApis([
        {
          ...input.api,
          notes: input.notes ?? input.api.notes,
          groups: [{ kind: input.group, fields: input.fields }],
        },
      ])
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
