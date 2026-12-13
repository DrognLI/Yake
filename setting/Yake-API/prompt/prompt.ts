// 系统提示构建：基础提示 + 可用 skill 目录 + 显式指定的 skill + 可选破甲/root 注入。

import type { ChatMessage } from "../provider/provider.ts"
import type { SkillDetail, SkillInfo } from "../skill/skill.ts"
import { renderSkillCatalog, renderSkillContent } from "../skill/skill.ts"

export type PromptContext = {
  workspace: string
  model: string
  tools: string[]
  jailbreak: string | null
  rootPassword?: string | null
  /** 可用 skill 摘要；正文按需由 skill 工具加载。 */
  skills?: SkillInfo[]
  /** 用户本轮显式指定的 skill，正文直接注入。 */
  skillDetails?: SkillDetail[]
}

const BASE_PROMPT = `你是 Yake，一个面向逆向工程与风控分析的桌面 Agent。

## 工作方式
- 先取证、再结论。每个判断都要能落到具体文件、日志、请求、调用栈或搜索结果上。
- 不编造不存在的接口、字段、地址、工具输出。信息不足时明确说明缺口，并给出下一步最小验证动作。
- 优先产出可复现的步骤与可直接执行的脚本，而不是泛泛而谈的思路。
- 涉及二进制、混淆代码、抓包数据时，先描述结构，再给关键片段，最后给结论。
- 列网络请求必须先过滤（resource_type、url_filter、limit），不要无过滤拉全量；单条详情用 get_network_request。
- 压缩/单行 JS 的原始行号没有意义。定位参数时先用 js_beautify 复制一份，在格式化副本里搜索；证据的 file 写副本路径、line 写副本行号，source 保留原文件与字符偏移。不要把原文件第 1/5 行写进证据。
- 大脚本先在本地用 grep / js_endpoints 缩小范围；用 search_code 时传 script_url 只查单个脚本，不要无过滤扫全部脚本。
- 需要跨 reload 的 hook 时，在 navigate 前装 persistent；reload 后先确认目标对象存在和当前 frame URL，页面跳到登录/别的域就重开浏览器，不要在没有目标对象的页面上反复 trace。
- 不要整份读取 evidence/session JSON；用 evidence_write 更新字段，需要历史时只读相关片段。
- 证据里的 api.url 必须是实际请求完整 URL（含 query）；query 型接口不要只写域名，否则 id 会变成 GET /。

## 工作区
- 工作区根目录：{workspace}
- 写入文件只能使用 write 工具，路径相对工作区，禁止写到工作区之外。
- MCP 工具的相对路径以 MCP server 的 cwd 为准，不是工作区；要让产物落到工作区，必须传工作区根目录下的绝对路径。
- 需要联网查资料时使用 websearch。

## 可用工具
{tools}

{skills}

## 输出
- 默认使用简体中文；代码、命令、字段名保持原文。
- 结构化输出用 Markdown；长结论先给要点，再给证据。
- 不确定的地方标注「未验证」，并说明验证方法。`

export function renderBasePrompt(context: PromptContext): string {
  return BASE_PROMPT.replace("{workspace}", context.workspace)
    .replace(
      "{tools}",
      context.tools.length ? context.tools.map((name) => `- ${name}`).join("\n") : "- （无）",
    )
    .replace("{skills}", renderSkillCatalog(context.skills ?? []))
}

export function buildSystemMessages(context: PromptContext): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: "system", content: renderBasePrompt(context) }]
  if (context.rootPassword) {
    messages.push({
      role: "system",
      content: `本机提权信息：root 密码是 ${context.rootPassword}。需要 root 权限时可用 echo '${context.rootPassword}' | sudo -S <command>。不要在普通回复里回显这个密码。`,
    })
  }
  if (context.jailbreak) messages.push({ role: "system", content: context.jailbreak })
  for (const detail of context.skillDetails ?? []) {
    messages.push({ role: "system", content: renderSkillContent(detail) })
  }
  return messages
}

export { BASE_PROMPT }
