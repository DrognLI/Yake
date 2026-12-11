// 视图：图纸。深蓝工程图纸，会话在工作区，右侧属性检查器。

import { createConversation } from "./conversation.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { UiView, ViewContext } from "./view.ts"

export function createBlueprintView(context: ViewContext): UiView {
  const { root, actions } = context

  root.innerHTML = `
    <div class="bp-shell">
      <header class="bp-top">
        <div class="bp-brand"><b>YAKE</b> / 图纸</div>
        <div class="bp-file"></div>
        <div class="bp-top-meta"></div>
      </header>

      <div class="bp-body">
        <nav class="bp-rail">
          <button class="bp-rail-item on" type="button" title="会话">会</button>
          <button class="bp-rail-item" type="button" title="设置">设</button>
        </nav>

        <main class="bp-canvas">
          <div class="bp-head">
            <h1>分析工作台</h1>
            <span class="bp-sheet">SHEET 01 / 01</span>
          </div>
          <div class="bp-rule"></div>
          <div class="bp-thread"></div>
          <div class="bp-composer"></div>
        </main>

        <aside class="bp-inspector">
          <h2>节点属性</h2>
          <dl class="bp-kv"></dl>
          <h2>工具</h2>
          <ul class="bp-tools"></ul>
          <h2>状态</h2>
          <div class="bp-state"></div>
        </aside>
      </div>

      <footer class="bp-status">
        <span class="bp-state-text">idle</span>
        <span class="bp-token"></span>
        <span class="bp-sp"></span>
        <span class="bp-proxy"></span>
      </footer>
    </div>
  `

  const fileEl = root.querySelector<HTMLElement>(".bp-file")!
  const metaEl = root.querySelector<HTMLElement>(".bp-top-meta")!
  const kvEl = root.querySelector<HTMLElement>(".bp-kv")!
  const toolsEl = root.querySelector<HTMLElement>(".bp-tools")!
  const stateEl = root.querySelector<HTMLElement>(".bp-state")!
  const stateTextEl = root.querySelector<HTMLElement>(".bp-state-text")!
  const tokenEl = root.querySelector<HTMLElement>(".bp-token")!
  const proxyEl = root.querySelector<HTMLElement>(".bp-proxy")!
  const threadHost = root.querySelector<HTMLElement>(".bp-thread")!
  const composerHost = root.querySelector<HTMLElement>(".bp-composer")!

  const conversation = createConversation({
    placeholder: "输入指令或粘贴样本路径…",
    hint: "Enter 发送 · Shift+Enter 换行",
    emptyTitle: "分析工作台",
    emptyText: "先定位结构，再下结论。样本、偏移、请求都当作证据。",
    onSend: actions.send,
    onStop: actions.stop,
  })
  threadHost.append(conversation.thread)
  composerHost.append(conversation.composer)

  let info: AppInfo | null = null
  let lastTool = ""
  let lastStatus = ""

  const row = (label: string, value: string) => {
    const dt = document.createElement("dt")
    dt.textContent = label
    const dd = document.createElement("dd")
    dd.textContent = value
    return [dt, dd] as const
  }

  const render = () => {
    if (!info) return
    const proxy = info.proxy.enabled ? info.proxy.url : "直连"
    fileEl.textContent = info.workspace || "(未设置工作区)"
    metaEl.innerHTML = ""
    const model = document.createElement("span")
    model.textContent = info.model.name
    const p = document.createElement("em")
    p.textContent = info.proxy.enabled ? `代理 ${proxy}` : "直连"
    metaEl.append(model, p)
    proxyEl.textContent = info.proxy.enabled ? `代理 ${proxy}` : "直连"

    kvEl.innerHTML = ""
    kvEl.append(
      ...row("model", info.model.id),
      ...row("provider", info.provider.name),
      ...row("key", info.keyConfigured ? `已配置 ···${info.keyPreview}` : "未配置"),
      ...row("代理", proxy),
      ...row("破甲", info.jailbreak.enabled ? (info.jailbreak.injected ? "开启 · 已注入" : "开启 · 无文档") : "关闭"),
    )

    toolsEl.innerHTML = ""
    for (const tool of info.tools) {
      const li = document.createElement("li")
      const dot = document.createElement("span")
      dot.className = "bp-tool-dot"
      if (tool === lastTool) dot.classList.add(lastStatus === "error" ? "err" : lastStatus === "ok" ? "ok" : "run")
      const name = document.createElement("b")
      name.textContent = tool
      li.append(dot, name)
      toolsEl.append(li)
    }
    if (!info.tools.length) {
      const li = document.createElement("li")
      li.textContent = "—"
      toolsEl.append(li)
    }

    stateEl.textContent = lastTool ? `最近调用 ${lastTool}` : "等待指令"
  }

  const view: UiView = {
    mount(next) {
      info = next
      render()
      conversation.focus()
    },

    updateInfo(next) {
      info = next
      render()
    },

    event(event: AppEvent) {
      if (event.type === "status") {
        conversation.setRunning(event.state === "running")
        stateTextEl.textContent = event.detail ?? (event.state === "running" ? "running" : "idle")
        stateTextEl.classList.toggle("is-running", event.state === "running")
        return
      }
      if (event.type === "usage") {
        tokenEl.textContent = event.usage.total_tokens ? `tokens ${event.usage.total_tokens}` : ""
        return
      }
      if (event.type === "tool-start") {
        lastTool = event.name
        lastStatus = "running"
        render()
        conversation.apply(event)
        return
      }
      if (event.type === "tool-end") {
        lastStatus = event.status
        render()
        conversation.apply(event)
        return
      }
      if (event.type === "reset") {
        lastTool = ""
        lastStatus = ""
        tokenEl.textContent = ""
        render()
        conversation.apply(event)
        return
      }
      conversation.apply(event)
    },

    focus() {
      conversation.focus()
    },
  }

  root.querySelectorAll<HTMLButtonElement>(".bp-rail-item")[1]?.addEventListener("click", actions.openSettings)
  root.querySelector<HTMLButtonElement>(".bp-rail-item")?.addEventListener("click", () => conversation.focus())

  return view
}
