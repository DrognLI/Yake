// SKILL 发现与读取。
// 支持两种布局：
//   <root>/<name>/SKILL.md
//   <root>/<name>/<name>.md（兼容 opencode 的命名）
//   <root>/<name>.md（单文件 skill）
// 根目录：setting/Yake-Tool/SKILLS、legacy SKILL、<workspace>/.Yake/skills。
// 本文件只做扫描/解析，不负责注入；注入见 prompt.ts，加载工具见 skill-tool/。

import { readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"
import { settingDir } from "../config/config.ts"

export type SkillSource = "global" | "workspace"

export type SkillInfo = {
  /** 相对根目录的 id，例如 output_template；工具按这个 id 查找。 */
  id: string
  name: string
  description: string
  /** SKILL.md 或 <name>.md 的绝对路径。 */
  path: string
  /** skill 所在目录；相对路径都相对于它。 */
  dir: string
  source: SkillSource
  /** skill 目录内的辅助文件（相对路径，不含 manifest），最多 200 个。 */
  files: string[]
}

export type SkillDetail = SkillInfo & {
  /** 去掉 frontmatter 的正文。 */
  content: string
}

export type SkillMeta = {
  name?: string
  description?: string
  license?: string
  allowedTools?: string
}

const MAX_SKILL_BYTES = 512 * 1024
const MAX_FILES = 200
const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"])

function normalizeId(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")
}

function isSafeId(value: string): boolean {
  if (!value || value === "." || value === "..") return false
  return !value.split("/").some((part) => !part || part === "." || part === ".." || part.includes("\0"))
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/** 只解析 skill 需要的 frontmatter 字段；支持 > / | 多行。 */
export function parseFrontmatter(text: string): { meta: SkillMeta; body: string } {
  const normalized = text.replace(/^﻿/, "").replace(/\r\n/g, "\n")
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized)
  if (!match) return { meta: {}, body: normalized }

  const meta: SkillMeta = {}
  const lines = match[1].split("\n")
  for (let index = 0; index < lines.length; index++) {
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[index])
    if (!pair) continue
    const key = pair[1]
    let value = pair[2]

    if (/^[>|][+-]?$/.test(value.trim())) {
      const folded = value.trim().startsWith(">")
      const collected: string[] = []
      while (index + 1 < lines.length && (/^\s+/.test(lines[index + 1]) || lines[index + 1].trim() === "")) {
        index++
        collected.push(lines[index].replace(/^\s{1,4}/, ""))
      }
      while (collected.length && !collected[collected.length - 1].trim()) collected.pop()
      value = collected.join(folded ? " " : "\n").trim()
    } else {
      value = unquote(value)
    }

    if (key === "name") meta.name = value
    if (key === "description") meta.description = value
    if (key === "license") meta.license = value
    if (key === "allowed-tools" || key === "allowed_tools") meta.allowedTools = value
  }

  return { meta, body: normalized.slice(match[0].length) }
}

async function readManifest(fullPath: string): Promise<string | null> {
  try {
    const info = await stat(fullPath)
    if (!info.isFile() || info.size > MAX_SKILL_BYTES) return null
    return await readFile(fullPath, "utf8")
  } catch {
    return null
  }
}

async function collectFiles(dir: string, exclude: string, prefix = "", out: string[] = []): Promise<string[]> {
  if (out.length >= MAX_FILES) return out
  let entries
  try {
    entries = await readdir(path.join(dir, prefix), { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (out.length >= MAX_FILES) break
    if (entry.name.startsWith(".") || entry.name === exclude) continue
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      await collectFiles(dir, exclude, relative, out)
    } else if (entry.isFile()) {
      out.push(relative)
    }
  }
  return out
}

type Candidate = { manifest: string; dir: string; id: string; source: SkillSource }

async function findCandidates(root: string, source: SkillSource, prefix = ""): Promise<Candidate[]> {
  let entries
  try {
    entries = await readdir(path.join(root, prefix), { withFileTypes: true })
  } catch {
    return []
  }

  const candidates: Candidate[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = path.join(root, relative)

    if (entry.isFile()) {
      if (!entry.name.endsWith(".md") || entry.name.toLowerCase() === "readme.md") continue
      const text = await readManifest(full)
      if (!text || !text.replace(/^﻿/, "").startsWith("---")) continue
      const id = normalizeId(relative.replace(/\.md$/i, ""))
      if (!isSafeId(id)) continue
      candidates.push({ manifest: full, dir: path.dirname(full), id, source })
      continue
    }

    if (!entry.isDirectory()) continue
    if (SKIP_DIRS.has(entry.name)) continue

    const manifestNames = ["SKILL.md", `${entry.name}.md`]
    let manifest: string | null = null
    for (const name of manifestNames) {
      const found = path.join(full, name)
      if (await readManifest(found)) {
        manifest = found
        break
      }
    }

    if (manifest) {
      const id = normalizeId(relative)
      if (isSafeId(id)) candidates.push({ manifest, dir: full, id, source })
      continue
    }

    candidates.push(...(await findCandidates(root, source, relative)))
  }
  return candidates
}

async function toSkill(candidate: Candidate): Promise<SkillInfo | null> {
  const text = await readManifest(candidate.manifest)
  if (text === null) return null
  const { meta } = parseFrontmatter(text)
  const fallback = path.basename(candidate.manifest).replace(/\.md$/i, "")
  const name = (meta.name || fallback).trim() || fallback
  if (!name) return null
  // 名称本身是安全标识符时优先当 id（例如 output_template/ 里的 mini_output_template），
  // 否则退回相对路径，避免展示名带空格/中文时无法作为工具参数。
  const id = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? name : candidate.id
  return {
    id,
    name,
    description: (meta.description ?? "").trim(),
    path: candidate.manifest,
    dir: candidate.dir,
    source: candidate.source,
    files: await collectFiles(candidate.dir, path.basename(candidate.manifest)),
  }
}

export function skillRoots(workspace?: string): Array<{ root: string; source: SkillSource }> {
  const roots: Array<{ root: string; source: SkillSource }> = [
    { root: path.join(settingDir(), "Yake-Tool", "SKILLS"), source: "global" },
    { root: path.join(settingDir(), "Yake-Tool", "SKILL"), source: "global" },
  ]
  if (workspace) {
    roots.push({ root: path.join(workspace, ".Yake", "skills"), source: "workspace" })
    roots.push({ root: path.join(workspace, ".Yake", "SKILLS"), source: "workspace" })
  }
  return roots
}

export async function listSkills(workspace?: string): Promise<SkillInfo[]> {
  const byId = new Map<string, SkillInfo>()
  for (const { root, source } of skillRoots(workspace)) {
    for (const candidate of await findCandidates(root, source)) {
      const skill = await toSkill(candidate)
      if (!skill) continue
      // 后扫描的根覆盖先扫描的根：workspace > legacy > 全局。
      byId.set(skill.id, skill)
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export function findSkill(skills: SkillInfo[], value: string): SkillInfo | undefined {
  const wanted = normalizeId(value).toLowerCase()
  if (!wanted) return undefined
  return (
    skills.find((skill) => skill.id.toLowerCase() === wanted) ??
    skills.find((skill) => skill.name.toLowerCase() === wanted) ??
    skills.find((skill) => skill.id.toLowerCase().endsWith(`/${wanted}`))
  )
}

export async function readSkill(skill: SkillInfo): Promise<SkillDetail> {
  const text = await readFile(skill.path, "utf8")
  const { body } = parseFrontmatter(text)
  return { ...skill, content: body.trim() }
}

/** 给模型的 skill 内容块，格式与 opencode 保持一致。 */
export function renderSkillContent(detail: SkillDetail): string {
  const files = detail.files.slice(0, 30)
  return [
    `<skill_content name="${detail.name}">`,
    `# Skill: ${detail.name}`,
    "",
    detail.content,
    "",
    `Base directory for this skill: ${detail.dir}`,
    "Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.",
    files.length ? "" : undefined,
    files.length ? "<skill_files>" : undefined,
    ...files.map((file) => `<file>${file}</file>`),
    files.length ? "</skill_files>" : undefined,
    "</skill_content>",
  ]
    .filter((line): line is string => line !== undefined)
    .join("\n")
}

/** 系统提示里的可用 skill 摘要；正文按需加载。 */
export function renderSkillCatalog(skills: SkillInfo[]): string {
  if (!skills.length) return ""
  const lines = [
    "## 可用 Skills",
    "当任务与某个 skill 的描述匹配，或用户用 `@<id>` / 明确写出 id 指定时，先调用 `skill` 工具加载完整说明，再按其中流程执行。不要凭空假设 skill 内容。",
    "",
  ]
  for (const skill of skills) {
    const description = skill.description.replace(/\s+/g, " ").trim().slice(0, 300)
    lines.push(`- \`${skill.id}\`（${skill.name}）${description ? `：${description}` : ""}`)
  }
  return lines.join("\n")
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** 从用户消息里找显式指定的 skill：@id、id、name。 */
export function findMentionedSkills(text: string, skills: SkillInfo[]): SkillInfo[] {
  if (!text.trim() || !skills.length) return []
  const found: SkillInfo[] = []
  for (const skill of skills) {
    const keys = [...new Set([skill.id, skill.name].filter(Boolean))]
    const hit = keys.some((key) => {
      const pattern = new RegExp(`(^|[^\\w@/-])(?:@)?${escapeRegExp(key)}(?=$|[^\\w/-])`, "i")
      return pattern.test(text)
    })
    if (hit) found.push(skill)
    if (found.length >= 3) break
  }
  return found
}
