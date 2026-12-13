// 工具：skill。按 id 加载 SKILL.md 正文、基准目录与文件列表。
// 技能列表常驻系统提示，正文只在命中时才进入上下文。

import type { ToolDefinition } from "../tool-registry/tool-registry.ts"
import { findSkill, listSkills, readSkill, renderSkillContent } from "../skill/skill.ts"

type SkillInput = { id?: string }

function readId(input: unknown): string {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const value = (input as SkillInput).id
  if (typeof value !== "string" || !value.trim()) throw new Error("id 必填")
  return value.trim()
}

export const skillTool: ToolDefinition = {
  name: "skill",
  description:
    "Load a skill's full instructions into the conversation. Call this when the task matches a skill description from the system prompt, or when the user mentions a skill id. Returns the SKILL.md body, its base directory, and bundled files.",
  parameters: {
    type: "object",
    properties: {
      id: {
        type: "string",
        description: "Skill id from the available skills list, e.g. output_template",
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
  async execute(input, context) {
    const id = readId(input)
    const skills = await listSkills(context.workspace)
    const skill = findSkill(skills, id)
    if (!skill) {
      const available = skills.length ? skills.map((entry) => entry.id).join(", ") : "（无）"
      throw new Error(`未找到 skill：${id}。可用：${available}`)
    }
    const detail = await readSkill(skill)
    return { output: renderSkillContent(detail), title: skill.name }
  },
}
