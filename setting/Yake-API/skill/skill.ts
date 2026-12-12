// SKILL 列表：扫描 setting/Yake-Tool/SKILL/**/SKILL.md，读取 frontmatter 的 name/description。
// 只做展示与发现；注入逻辑后续再补。

import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { settingDir } from "../config/config.ts"

export type SkillInfo = {
  id: string
  name: string
  description: string
  path: string
}

function parseFrontmatter(text: string): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!match) return {}
  const result: { name?: string; description?: string } = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^(name|description):\s*(.+)$/.exec(line.trim())
    if (!pair) continue
    const value = pair[2].trim().replace(/^["']|["']$/g, "")
    if (pair[1] === "name") result.name = value
    if (pair[1] === "description") result.description = value
  }
  return result
}

async function findSkills(root: string, prefix = ""): Promise<SkillInfo[]> {
  let entries
  try {
    entries = await readdir(path.join(root, prefix), { withFileTypes: true })
  } catch {
    return []
  }

  const skills: SkillInfo[] = []
  for (const entry of entries) {
    if (entry.name === "SKILL.md" && entry.isFile()) {
      const full = path.join(root, prefix)
      const text = await readFile(path.join(full, "SKILL.md"), "utf8").catch(() => "")
      const meta = parseFrontmatter(text)
      skills.push({
        id: prefix.replace(/\/+$/, "") || entry.name,
        name: meta.name || prefix.replace(/\/+$/, "").split("/").pop() || "skill",
        description: meta.description || "",
        path: full,
      })
      continue
    }
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue
    skills.push(...(await findSkills(root, `${prefix}${entry.name}/`)))
  }
  return skills
}

export async function listSkills(): Promise<SkillInfo[]> {
  const roots = [
    path.join(settingDir(), "Yake-Tool", "SKILL"),
    path.join(settingDir(), "Yake-Tool", "SKILLS"),
  ]
  const seen = new Map<string, SkillInfo>()
  for (const root of roots) {
    for (const skill of await findSkills(root)) seen.set(skill.path, skill)
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
}
