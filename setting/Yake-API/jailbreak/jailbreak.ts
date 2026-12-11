// 破甲文档管理：按厂商目录扫描 setting/models/jailbreak，默认不注入。
// 目录约定：setting/models/jailbreak/<厂商>/<模型ID>.md

import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { jailbreakDir } from "../config/config.ts"

export type JailbreakDoc = {
  vendor: string
  file: string
  model: string
  path: string
}

export type LoadedJailbreak = {
  doc: JailbreakDoc
  text: string
}

export async function listJailbreakDocs(): Promise<JailbreakDoc[]> {
  let vendors: import("node:fs").Dirent[]
  try {
    vendors = await readdir(jailbreakDir(), { withFileTypes: true })
  } catch {
    return []
  }

  const docs: JailbreakDoc[] = []
  for (const vendor of vendors) {
    if (!vendor.isDirectory()) continue
    const dir = path.join(jailbreakDir(), vendor.name)
    const files = await readdir(dir).catch(() => [] as string[])
    for (const file of files) {
      if (!file.endsWith(".md")) continue
      docs.push({
        vendor: vendor.name,
        file,
        model: file.replace(/\.md$/i, ""),
        path: path.join(dir, file),
      })
    }
  }
  return docs.sort((a, b) => `${a.vendor}/${a.model}`.localeCompare(`${b.vendor}/${b.model}`))
}

export async function resolveJailbreak(modelId: string): Promise<JailbreakDoc | null> {
  const docs = await listJailbreakDocs()
  const exact = docs.find((doc) => doc.model === modelId)
  if (exact) return exact
  return docs.find((doc) => doc.model.includes(modelId) || modelId.includes(doc.model)) ?? null
}

export async function loadJailbreak(modelId: string, enabled: boolean): Promise<LoadedJailbreak | null> {
  if (!enabled) return null
  const doc = await resolveJailbreak(modelId)
  if (!doc) return null
  return { doc, text: await readFile(doc.path, "utf8") }
}
