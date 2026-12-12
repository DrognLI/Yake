// 系统提示构建：基础提示 + 可选的破甲文档（默认不注入）。

import type { ChatMessage } from "../provider/provider.ts"

export type PromptContext = {
  workspace: string
  model: string
  tools: string[]
  jailbreak: string | null
  rootPassword?: string | null
}

const BASE_PROMPT = `你是 Yake，一个面向逆向工程与风控分析的桌面 Agent。

## 工作方式
- 先取证、再结论。每个判断都要能落到具体文件、日志、请求、调用栈或搜索结果上。
- 不编造不存在的接口、字段、地址、工具输出。信息不足时明确说明缺口，并给出下一步最小验证动作。
- 优先产出可复现的步骤与可直接执行的脚本，而不是泛泛而谈的思路。
- 涉及二进制、混淆代码、抓包数据时，先描述结构，再给关键片段，最后给结论。

## 工作区
- 工作区根目录：{workspace}
- 写入文件只能使用 write_file，路径相对工作区，禁止写到工作区之外。
- 需要联网查资料时使用 web_search。

## 可用工具
{tools}

## 输出
- 默认使用简体中文；代码、命令、字段名保持原文。
- 结构化输出用 Markdown；长结论先给要点，再给证据。
- 不确定的地方标注「未验证」，并说明验证方法。`

export function renderBasePrompt(context: PromptContext): string {
  return BASE_PROMPT.replace("{workspace}", context.workspace).replace(
    "{tools}",
    context.tools.length ? context.tools.map((name) => `- ${name}`).join("\n") : "- （无）",
  )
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
  return messages
}

export { BASE_PROMPT }
