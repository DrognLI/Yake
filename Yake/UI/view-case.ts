// 视图：档案。左侧案件索引，中间文档纸，右侧边注，底部行内输入。

import { createConversation } from "./conversation.ts"
import type { SessionListEntry } from "./types.ts"
import type { SessionSnapshot } from "../../setting/Yake-API/session/session.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { UiView, ViewContext } from "./view.ts"

const DATE = new Date().toISOString().slice(0, 10)

function timeLabel(value: number): string {
  const date = new Date(value)
  const hh = String(date.getHours()).padStart(2, "0")
  const mm = String(date.getMinutes()).padStart(2, "0")
  return `${hh}:${mm}`
}

export function createCaseView(context: ViewContext): UiView {
  const { root, actions } = context

  root.innerHTML = `
    <div class="case-shell">
      <aside class="case-index">
        <div class="case-brand">Yake<span>RE / RISK CONTROL</span></div>
        <div class="case-no">
          <b>CASE 2026-1211</b>
          <span class="case-no-sub">进行中</span>
        </div>
        <div class="case-label">会话</div>
        <div class="case-sessions"></div>
        <button class="case-new" type="button">＋ 新会话</button>
        <div class="case-spacer"></div>
        <div class="case-index-foot">
          <span class="case-count"></span>
          <button class="case-settings" type="button">设置</button>
        </div>
      </aside>

      <main class="case-desk">
        <article class="case-sheet">
          <header class="case-head">
            <div class="case-head-main">
              <div class="case-kicker">ANALYSIS NOTE · <span class="case-date"></span></div>
              <h1 class="case-title">新会话</h1>
              <div class="case-sub"></div>
            </div>
            <div class="case-stamp">进行中</div>
          </header>

          <div class="case-grid">
            <div class="case-main"></div>
            <aside class="case-margin"></aside>
          </div>

          <footer class="case-foot">
            <span class="case-model"></span>
            <span class="case-proxy"></span>
            <span class="case-sp"></span>
            <span class="case-usage"></span>
          </footer>

          <div class="case-composer"></div>
        </article>
      </main>
    </div>
  `

  const titleEl = root.querySelector<HTMLElement>(".case-title")!
  const subEl = root.querySelector<HTMLElement>(".case-sub")!
  const dateEl = root.querySelector<HTMLElement>(".case-date")!
  const stampEl = root.querySelector<HTMLElement>(".case-stamp")!
  const sessionsEl = root.querySelector<HTMLElement>(".case-sessions")!
  const countEl = root.querySelector<HTMLElement>(".case-count")!
  const marginEl = root.querySelector<HTMLElement>(".case-margin")!
  const modelEl = root.querySelector<HTMLElement>(".case-model")!
  const proxyEl = root.querySelector<HTMLElement>(".case-proxy")!
  const usageEl = root.querySelector<HTMLElement>(".case-usage")!
  const mainEl = root.querySelector<HTMLElement>(".case-main")!
  const composerEl = root.querySelector<HTMLElement>(".case-composer")!

  dateEl.textContent = DATE

  const conversation = createConversation({
    placeholder: "描述目标、贴样本路径，或直接说下一步要做什么",
    hint: "Enter 发送 · Shift+Enter 换行 · 右键消息可撤回/分支",
    emptyTitle: "新案件",
    emptyText: "描述目标，先取证，再下结论。",
    onSend: actions.send,
    onStop: actions.stop,
    onBranch: actions.branch,
    onRevert: actions.revert,
  })
  mainEl.append(conversation.thread)
  composerEl.append(conversation.composer)

  let info: AppInfo | null = null
  let title = "新会话"
  let toolCount = 0
  let lastTool = ""
  let activeId = ""
  let sessions: SessionListEntry[] = []

  const setTitle = (next: string) => {
    title = next || "新会话"
    titleEl.textContent = title
  }

  const renderSessions = () => {
    sessionsEl.innerHTML = ""
    for (const entry of sessions) {
      const item = document.createElement("button")
      item.type = "button"
      item.className = `case-item${entry.id === activeId ? " on" : ""}`
      const name = document.createElement("b")
      name.textContent = entry.title || "新会话"
      const time = document.createElement("i")
      time.textContent = timeLabel(entry.updatedAt)
      item.append(name, time)
      item.addEventListener("click", () => {
        if (entry.id !== activeId) actions.switchSession(entry.id)
      })
      sessionsEl.append(item)
    }
  }

  const addNote = (label: string, value: string) => {
    const note = document.createElement("div")
    note.className = "case-note"
    const b = document.createElement("b")
    b.textContent = label
    const span = document.createElement("span")
    span.textContent = value
    note.append(b, span)
    marginEl.append(note)
  }

  const renderStatic = () => {
    if (!info) return
    const proxy = info.proxy.enabled ? info.proxy.url : "直连"
    modelEl.textContent = `model ${info.model.id}`
    proxyEl.textContent = `proxy ${proxy}`
    subEl.textContent = `${info.provider.name} · ${info.model.name}`
    countEl.textContent = `工具 ${toolCount} · 会话 ${sessions.length}`

    marginEl.innerHTML = ""
    addNote("模型", `${info.model.id}${info.model.reasoningEffort ? ` · ${info.model.reasoningEffort}` : ""}`)
    addNote("密钥", info.keyConfigured ? `已配置 ···${info.keyPreview}` : "未配置")
    addNote("代理", proxy)
    addNote("工作区", info.workspace || "—")
    addNote("工具", info.tools.length ? info.tools.join(" / ") : "—")
    if (lastTool) addNote("最近调用", lastTool)
  }

  const setStatus = (state: "idle" | "running") => {
    stampEl.textContent = state === "running" ? "分析中" : "进行中"
    stampEl.classList.toggle("is-running", state === "running")
  }

  const view: UiView = {
    mount(next) {
      info = next
      renderStatic()
      renderSessions()
      conversation.focus()
    },

    updateInfo(next) {
      info = next
      renderStatic()
    },

    session(snapshot: SessionSnapshot, entries: SessionListEntry[], draft?: string) {
      sessions = entries
      activeId = snapshot.id
      setTitle(snapshot.title)
      conversation.reset()
      for (const message of snapshot.messages) conversation.apply({ type: "message", message })
      conversation.setRunning(snapshot.status === "running")
      if (draft !== undefined) conversation.setDraft(draft)
      setStatus(snapshot.status)
      renderSessions()
      renderStatic()
    },

    event(event: AppEvent) {
      if (event.type === "status") {
        conversation.setRunning(event.state === "running")
        setStatus(event.state)
        return
      }
      if (event.type === "usage") {
        usageEl.textContent = event.usage.total_tokens ? `tokens ${event.usage.total_tokens}` : ""
        return
      }
      if (event.type === "message" && event.message.role === "user" && title === "新会话") {
        setTitle(event.message.content.slice(0, 28))
        renderSessions()
      }
      if (event.type === "tool-start") {
        toolCount += 1
        lastTool = event.name
        renderStatic()
        conversation.apply(event)
        return
      }
      if (event.type === "reset") {
        setTitle("新会话")
        toolCount = 0
        lastTool = ""
        usageEl.textContent = ""
        renderStatic()
        conversation.apply(event)
        return
      }
      conversation.apply(event)
    },

    focus() {
      conversation.focus()
    },
  }

  root.querySelector<HTMLButtonElement>(".case-settings")!.addEventListener("click", actions.openSettings)
  root.querySelector<HTMLButtonElement>(".case-new")!.addEventListener("click", actions.reset)

  return view
}
