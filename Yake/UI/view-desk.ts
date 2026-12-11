// 视图：控制台。浅色非对称双栏：左对话，右工具/信息栏。

import { createConversation } from "./conversation.ts"
import type { SessionListEntry } from "./types.ts"
import type { SessionSnapshot } from "../../setting/Yake-API/session/session.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { UiView, ViewContext } from "./view.ts"

export function createDeskView(context: ViewContext): UiView {
  const { root, actions } = context

  root.innerHTML = `
    <div class="desk-shell">
      <header class="desk-top">
        <div class="desk-brand">Yake<span>.</span></div>
        <div class="desk-crumb">工作台</div>
        <select class="desk-session" title="切换会话"></select>
        <button class="desk-new" type="button">＋ 新会话</button>
        <button class="desk-delete" type="button" title="删除当前会话">删除</button>
        <div class="desk-search" title="搜索暂未接入">搜索会话、文件、证据 <kbd>⌘K</kbd></div>
        <div class="desk-sp"></div>
        <button class="desk-chip" type="button"></button>
        <button class="desk-settings" type="button">设置</button>
      </header>

      <div class="desk-body">
        <section class="desk-chat">
          <div class="desk-thread"></div>
          <div class="desk-composer"></div>
        </section>

        <aside class="desk-rail">
          <div class="desk-tabs">
            <button class="desk-tab on" type="button" data-tab="tools">工具</button>
            <button class="desk-tab" type="button" data-tab="info">信息</button>
          </div>
          <div class="desk-pane desk-tools"></div>
          <div class="desk-pane desk-info" hidden></div>
        </aside>
      </div>

      <footer class="desk-status">
        <span class="desk-state">空闲</span>
        <span class="desk-usage"></span>
        <span class="desk-sp"></span>
        <span class="desk-proxy"></span>
        <span class="desk-model"></span>
      </footer>
    </div>
  `

  const crumbEl = root.querySelector<HTMLElement>(".desk-crumb")!
  const sessionSelect = root.querySelector<HTMLSelectElement>(".desk-session")!
  const chipEl = root.querySelector<HTMLButtonElement>(".desk-chip")!
  const stateEl = root.querySelector<HTMLElement>(".desk-state")!
  const usageEl = root.querySelector<HTMLElement>(".desk-usage")!
  const proxyEl = root.querySelector<HTMLElement>(".desk-proxy")!
  const modelEl = root.querySelector<HTMLElement>(".desk-model")!
  const toolsPane = root.querySelector<HTMLElement>(".desk-tools")!
  const infoPane = root.querySelector<HTMLElement>(".desk-info")!
  const tabs = [...root.querySelectorAll<HTMLButtonElement>(".desk-tab")]
  const threadHost = root.querySelector<HTMLElement>(".desk-thread")!
  const composerHost = root.querySelector<HTMLElement>(".desk-composer")!

  const conversation = createConversation({
    placeholder: "描述目标、贴样本路径，或直接说下一步要做什么",
    hint: "Enter 发送 · Shift+Enter 换行",
    emptyTitle: "工作台",
    emptyText: "证据优先。先看运行时，再看源码。",
    onSend: actions.send,
    onStop: actions.stop,
    onBranch: actions.branch,
    onRevert: actions.revert,
  })
  threadHost.append(conversation.thread)
  composerHost.append(conversation.composer)

  let info: AppInfo | null = null
  let lastTool = ""
  let lastStatus = ""
  let toolCount = 0
  let activeId = ""
  let title = "工作台"

  const renderTools = () => {
    toolsPane.innerHTML = ""
    const head = document.createElement("div")
    head.className = "desk-pane-head"
    head.textContent = `TOOLS · ${info?.tools.length ?? 0} · 调用 ${toolCount}`
    toolsPane.append(head)
    for (const tool of info?.tools ?? []) {
      const row = document.createElement("div")
      row.className = "desk-tool-row"
      const dot = document.createElement("span")
      dot.className = "desk-dot"
      if (tool === lastTool) dot.classList.add(lastStatus === "error" ? "err" : lastStatus === "ok" ? "ok" : "run")
      const name = document.createElement("b")
      name.textContent = tool
      const note = document.createElement("span")
      note.className = "desk-note"
      note.textContent = tool === lastTool ? (lastStatus === "running" ? "运行中" : lastStatus === "ok" ? "完成" : "失败") : ""
      row.append(dot, name, note)
      toolsPane.append(row)
    }
    if (!info?.tools.length) {
      const empty = document.createElement("div")
      empty.className = "desk-note"
      empty.textContent = "未注册工具"
      toolsPane.append(empty)
    }
  }

  const renderInfo = () => {
    if (!info) return
    infoPane.innerHTML = ""
    const kv = document.createElement("dl")
    kv.className = "desk-kv"
    const entries: Array<[string, string]> = [
      ["provider", info.provider.name],
      ["model", info.model.id],
      ["context", info.model.contextWindow ? `${Math.round(info.model.contextWindow / 1000)}k` : "—"],
      ["reasoning", info.model.reasoningEffort ?? "—"],
      ["key", info.keyConfigured ? `已配置 ···${info.keyPreview}` : "未配置"],
      ["proxy", info.proxy.enabled ? info.proxy.url : "直连"],
      ["jailbreak", info.jailbreak.enabled ? (info.jailbreak.injected ? "开 · 已注入" : "开 · 无文档") : "关"],
      ["workspace", info.workspace || "—"],
    ]
    for (const [key, value] of entries) {
      const dt = document.createElement("dt")
      dt.textContent = key
      const dd = document.createElement("dd")
      dd.textContent = value
      kv.append(dt, dd)
    }
    infoPane.append(kv)
  }

  const contextLabel = (value: number | undefined): string => {
    if (!value) return "—"
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
    return `${Math.round(value / 1000)}k`
  }

  const renderSessions = (entries: SessionListEntry[]) => {
    sessionSelect.innerHTML = ""
    for (const entry of entries) {
      const option = document.createElement("option")
      option.value = entry.id
      option.textContent = entry.title || "新会话"
      sessionSelect.append(option)
    }
    if (entries.some((entry) => entry.id === activeId)) sessionSelect.value = activeId
  }

  const renderHeader = () => {
    if (!info) return
    crumbEl.textContent = title
    chipEl.textContent = `${info.model.name} · ${contextLabel(info.model.contextWindow)}`
    const proxy = info.proxy.enabled ? info.proxy.url : "直连"
    proxyEl.textContent = `proxy ${proxy}`
    modelEl.textContent = info.model.id
    proxyEl.title = info.proxy.enabled ? info.proxy.url : "未启用代理"
  }

  const renderAll = () => {
    renderHeader()
    renderTools()
    renderInfo()
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((entry) => entry.classList.toggle("on", entry === tab))
      const tools = tab.dataset.tab === "tools"
      toolsPane.hidden = !tools
      infoPane.hidden = tools
    })
  })

  const view: UiView = {
    mount(next) {
      info = next
      renderAll()
      conversation.focus()
    },

    updateInfo(next) {
      info = next
      renderAll()
    },

    session(snapshot: SessionSnapshot, entries: SessionListEntry[], draft?: string) {
      activeId = snapshot.id
      title = snapshot.title || "工作台"
      conversation.reset()
      for (const message of snapshot.messages) conversation.apply({ type: "message", message })
      conversation.setRunning(snapshot.status === "running")
      if (draft !== undefined) conversation.setDraft(draft)
      stateEl.textContent = snapshot.status === "running" ? "运行中" : "空闲"
      stateEl.classList.toggle("is-running", snapshot.status === "running")
      renderSessions(entries)
      renderHeader()
    },

    event(event: AppEvent) {
      if (event.type === "status") {
        conversation.setRunning(event.state === "running")
        stateEl.textContent = event.detail ?? (event.state === "running" ? "运行中" : "空闲")
        stateEl.classList.toggle("is-running", event.state === "running")
        return
      }
      if (event.type === "usage") {
        usageEl.textContent = event.usage.total_tokens
          ? `tokens ${event.usage.prompt_tokens ?? 0} → ${event.usage.completion_tokens ?? 0} · 共 ${event.usage.total_tokens}`
          : ""
        return
      }
      if (event.type === "message" && event.message.role === "user" && title === "工作台") {
        title = event.message.content.slice(0, 24) || "工作台"
        renderHeader()
      }
      if (event.type === "tool-start") {
        toolCount += 1
        lastTool = event.name
        lastStatus = "running"
        renderTools()
        conversation.apply(event)
        return
      }
      if (event.type === "tool-end") {
        lastStatus = event.status
        renderTools()
        conversation.apply(event)
        return
      }
      if (event.type === "reset") {
        lastTool = ""
        lastStatus = ""
        toolCount = 0
        usageEl.textContent = ""
        renderTools()
        conversation.apply(event)
        return
      }
      conversation.apply(event)
    },

    focus() {
      conversation.focus()
    },
  }

  sessionSelect.addEventListener("change", () => {
    if (sessionSelect.value && sessionSelect.value !== activeId) actions.switchSession(sessionSelect.value)
  })

  chipEl.addEventListener("click", actions.openSettings)
  root.querySelector<HTMLButtonElement>(".desk-new")!.addEventListener("click", actions.reset)
  root.querySelector<HTMLButtonElement>(".desk-delete")!.addEventListener("click", () => {
    if (!activeId) return
    if (!window.confirm("删除当前会话？此操作不可撤销。")) return
    actions.deleteSession(activeId)
  })
  root.querySelector<HTMLButtonElement>(".desk-settings")!.addEventListener("click", actions.openSettings)

  return view
}
