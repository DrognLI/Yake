// 视图：控制台。三栏：证据链 / 对话 / 工具与信息。
// 左右栏可折叠、可拖拽调宽；证据链来自 .Yake/evidence.json。

import { createConversation } from "./conversation.ts"
import type { SessionListEntry } from "./types.ts"
import type { SessionSnapshot } from "../../setting/Yake-API/session/session.ts"
import type { EvidenceApi, EvidenceFile, EvidenceGroup } from "../../setting/Yake-API/evidence/evidence.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { UiView, ViewContext } from "./view.ts"

const GROUP_LABEL: Record<string, string> = {
  headers: "Headers",
  cookie: "Cookie",
  data: "Data",
  other: "其他",
}

const TAG_CLASS = (tag: string): string => {
  if (tag.includes("逆向")) return "red"
  if (tag.includes("定位")) return "green"
  if (tag.includes("验证")) return "amber"
  return "gray"
}

function element(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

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

      <div class="desk-metrics">
        <span class="metric-pill">
          <span class="metric-icon">⟳</span>
          <span class="m-rounds">0 轮</span>
          <span class="m-steps">0 步</span>
          <span class="m-tps">0 tok/s</span>
        </span>
        <span class="metric-pill">
          <span class="metric-icon">▤</span>
          <span class="m-total">0 tok</span>
          <span class="m-cache">缓存命中 0%</span>
        </span>
        <span class="metric-pill">
          <span class="metric-ring"></span>
          <span class="m-context">0%</span>
        </span>
      </div>

      <div class="desk-body">
        <aside class="desk-evidence">
          <div class="de-head">
            <span class="de-title">证据链</span>
            <span class="de-count">0</span>
            <button class="de-all" type="button" title="全部展开">展开</button>
            <button class="de-none" type="button" title="全部折叠">折叠</button>
            <button class="de-toggle" type="button" title="收起证据链">‹</button>
          </div>
          <div class="de-tree"></div>
          <div class="de-empty">还没有证据。抓包或分析接口后，证据会出现在这里。</div>
          <div class="de-collapsed">
            <button class="de-expand" type="button" title="展开证据链">›</button>
            <span class="de-collapsed-count">0</span>
          </div>
        </aside>

        <div class="desk-splitter" data-side="left"></div>

        <section class="desk-chat">
          <div class="desk-thread"></div>
          <div class="desk-composer"></div>
        </section>

        <div class="desk-splitter" data-side="right"></div>

        <aside class="desk-rail">
          <div class="desk-tabs">
            <button class="desk-tab on" type="button" data-tab="tools">工具</button>
            <button class="desk-tab" type="button" data-tab="mcp">MCP</button>
            <button class="desk-tab" type="button" data-tab="skill">SKILL</button>
            <button class="desk-tab" type="button" data-tab="info">信息</button>
            <button class="dr-toggle" type="button" title="收起右栏">›</button>
          </div>
          <div class="desk-pane desk-tools"></div>
          <div class="desk-pane desk-mcp" hidden></div>
          <div class="desk-pane desk-skill" hidden></div>
          <div class="desk-pane desk-info" hidden></div>
          <div class="dr-collapsed">
            <button class="dr-expand" type="button" title="展开右栏">‹</button>
          </div>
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

  const bodyEl = root.querySelector<HTMLElement>(".desk-body")!
  const crumbEl = root.querySelector<HTMLElement>(".desk-crumb")!
  const sessionSelect = root.querySelector<HTMLSelectElement>(".desk-session")!
  const chipEl = root.querySelector<HTMLButtonElement>(".desk-chip")!
  const stateEl = root.querySelector<HTMLElement>(".desk-state")!
  const usageEl = root.querySelector<HTMLElement>(".desk-usage")!
  const proxyEl = root.querySelector<HTMLElement>(".desk-proxy")!
  const modelEl = root.querySelector<HTMLElement>(".desk-model")!
  const toolsPane = root.querySelector<HTMLElement>(".desk-tools")!
  const mcpPane = root.querySelector<HTMLElement>(".desk-mcp")!
  const skillPane = root.querySelector<HTMLElement>(".desk-skill")!
  const infoPane = root.querySelector<HTMLElement>(".desk-info")!
  const metricRounds = root.querySelector<HTMLElement>(".m-rounds")!
  const metricSteps = root.querySelector<HTMLElement>(".m-steps")!
  const metricTps = root.querySelector<HTMLElement>(".m-tps")!
  const metricTotal = root.querySelector<HTMLElement>(".m-total")!
  const metricCache = root.querySelector<HTMLElement>(".m-cache")!
  const metricContext = root.querySelector<HTMLElement>(".m-context")!
  const tabs = [...root.querySelectorAll<HTMLButtonElement>(".desk-tab")]
  const threadHost = root.querySelector<HTMLElement>(".desk-thread")!
  const composerHost = root.querySelector<HTMLElement>(".desk-composer")!
  const treeEl = root.querySelector<HTMLElement>(".de-tree")!
  const emptyEl = root.querySelector<HTMLElement>(".de-empty")!
  const countEl = root.querySelector<HTMLElement>(".de-count")!
  const collapsedCountEl = root.querySelector<HTMLElement>(".de-collapsed-count")!

  const conversation = createConversation({
    placeholder: "描述目标、贴样本路径，或直接说下一步要做什么",
    hint: "Enter 发送 · Shift+Enter 换行 · 右键消息可撤回/分支",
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
  let evidence: EvidenceFile = { version: 1, updatedAt: 0, apis: [] }
  const openState = new Map<string, boolean>()

  let rounds = 0
  let steps = 0
  let totalTokens = 0
  let promptTokens = 0
  let lastPromptTokens = 0
  let cachedTokens = 0
  let runStart = 0
  let runCompletion = 0
  let tps = 0

  // ---------- 布局：拖拽与折叠 ----------

  const storedLeft = localStorage.getItem("yake.desk.leftCollapsed")
  const storedRight = localStorage.getItem("yake.desk.rightCollapsed")
  let leftWidth = Number(localStorage.getItem("yake.desk.leftWidth")) || 280
  let rightWidth = Number(localStorage.getItem("yake.desk.rightWidth")) || 260
  // 小窗口首次打开时自动收起右栏，保证对话宽度。
  let leftCollapsed = storedLeft === null ? window.innerWidth < 780 : storedLeft === "1"
  let rightCollapsed = storedRight === null ? window.innerWidth < 1080 : storedRight === "1"

  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
  const applyLayout = () => {
    bodyEl.style.setProperty("--dw-left", leftCollapsed ? "44px" : `${leftWidth}px`)
    bodyEl.style.setProperty("--dw-right", rightCollapsed ? "44px" : `${rightWidth}px`)
    bodyEl.classList.toggle("left-collapsed", leftCollapsed)
    bodyEl.classList.toggle("right-collapsed", rightCollapsed)
  }
  const saveLayout = () => {
    localStorage.setItem("yake.desk.leftWidth", String(leftWidth))
    localStorage.setItem("yake.desk.rightWidth", String(rightWidth))
    localStorage.setItem("yake.desk.leftCollapsed", leftCollapsed ? "1" : "0")
    localStorage.setItem("yake.desk.rightCollapsed", rightCollapsed ? "1" : "0")
  }

  const startDrag = (side: "left" | "right") => (event: MouseEvent) => {
    event.preventDefault()
    if (side === "left" && leftCollapsed) return
    if (side === "right" && rightCollapsed) return
    const startX = event.clientX
    const startLeft = leftWidth
    const startRight = rightWidth
    const move = (moveEvent: MouseEvent) => {
      if (side === "left") leftWidth = clamp(startLeft + (moveEvent.clientX - startX), 220, 560)
      else rightWidth = clamp(startRight - (moveEvent.clientX - startX), 240, 560)
      applyLayout()
    }
    const up = () => {
      document.removeEventListener("mousemove", move)
      document.removeEventListener("mouseup", up)
      saveLayout()
    }
    document.addEventListener("mousemove", move)
    document.addEventListener("mouseup", up)
  }

  for (const splitter of root.querySelectorAll<HTMLElement>(".desk-splitter")) {
    splitter.addEventListener("mousedown", startDrag(splitter.dataset.side as "left" | "right"))
  }

  root.querySelector<HTMLElement>(".de-toggle")!.addEventListener("click", () => {
    leftCollapsed = true
    applyLayout()
    saveLayout()
  })
  const fitsChat = (): boolean =>
    window.innerWidth - (leftCollapsed ? 44 : leftWidth) - (rightCollapsed ? 44 : rightWidth) - 8 >= 420

  root.querySelector<HTMLElement>(".de-expand")!.addEventListener("click", () => {
    leftCollapsed = false
    if (!fitsChat()) rightCollapsed = true
    applyLayout()
    saveLayout()
  })
  root.querySelector<HTMLElement>(".dr-toggle")!.addEventListener("click", () => {
    rightCollapsed = true
    applyLayout()
    saveLayout()
  })
  root.querySelector<HTMLElement>(".dr-expand")!.addEventListener("click", () => {
    rightCollapsed = false
    if (!fitsChat()) leftCollapsed = true
    applyLayout()
    saveLayout()
  })

  // ---------- 证据链 ----------

  const isOpen = (key: string, fallback: boolean) => openState.get(key) ?? fallback

  const toggle = (key: string, fallback: boolean) => {
    openState.set(key, !isOpen(key, fallback))
    renderEvidence()
  }

  let tip: HTMLElement | null = null
  let tipTimer: number | undefined

  const hideTip = () => {
    if (tipTimer !== undefined) clearTimeout(tipTimer)
    tipTimer = undefined
    tip?.remove()
    tip = null
  }

  const showTip = (anchor: HTMLElement, text: string) => {
    hideTip()
    const box = element("div", "de-tip")
    const pre = element("pre", "", text)
    const copy = element("button", "de-tip-copy", "复制")
    copy.addEventListener("click", () => {
      void navigator.clipboard.writeText(text)
      copy.textContent = "已复制"
    })
    box.append(pre, copy)
    document.body.append(box)
    const rect = anchor.getBoundingClientRect()
    const boxRect = box.getBoundingClientRect()
    box.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - boxRect.width - 8))}px`
    box.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - boxRect.height - 8)}px`
    tip = box
  }

  const fieldCount = (api: EvidenceApi) => api.groups.reduce((sum, group) => sum + group.fields.length, 0)

  const renderField = (api: EvidenceApi, field: EvidenceApi["groups"][number]["fields"][number]) => {
    const row = element("div", "de-field")
    const key = element("span", "de-key", field.key)
    const value = field.value ?? ""
    const shown = value.length > 48 ? `${value.slice(0, 48)}…` : value || "—"
    const val = element("span", "de-val", shown)
    if (value.length > 48) {
      val.dataset.full = value
      val.addEventListener("mouseenter", () => {
        hideTip()
        tipTimer = window.setTimeout(() => showTip(val, value), 1000)
      })
      val.addEventListener("mouseleave", hideTip)
    }
    const dot = element("span", `de-dot ${field.status}`)
    const tags = element("span", "de-tags")
    for (const tag of field.tags) tags.append(element("span", `de-tag ${TAG_CLASS(tag)}`, tag))
    row.append(key, val, tags, dot)
    row.addEventListener("dblclick", () => void navigator.clipboard.writeText(`${field.key}=${value}`))
    return row
  }

  const renderGroup = (api: EvidenceApi, group: EvidenceGroup) => {
    const key = `group:${api.id}:${group.kind}`
    const open = isOpen(key, false)
    const box = element("div", "de-group")
    const head = element("div", "de-group-head")
    const chevron = element("span", "de-chev", open ? "▾" : "▸")
    const label = element("span", "de-group-label", GROUP_LABEL[group.kind] ?? group.kind)
    const count = element("span", "de-badge", String(group.fields.length))
    head.append(chevron, label, count)
    head.addEventListener("click", () => toggle(key, false))
    box.append(head)

    if (open) {
      const fields = element("div", "de-fields")
      for (const field of group.fields) fields.append(renderField(api, field))
      box.append(fields)
    }
    return box
  }

  const renderApi = (api: EvidenceApi) => {
    const key = `api:${api.id}`
    const open = isOpen(key, true)
    const box = element("div", "de-api")
    const head = element("div", "de-api-head")
    const chevron = element("span", "de-chev", open ? "▾" : "▸")
    const method = element("span", `de-method ${api.method.toLowerCase()}`, api.method)
    const pathEl = element("span", "de-path", api.path)
    const count = element("span", "de-badge", String(fieldCount(api)))
    const dot = element("span", `de-dot ${api.status}`)
    head.append(chevron, method, pathEl, count, dot)
    head.addEventListener("click", () => toggle(key, true))
    box.append(head)

    if (open) {
      if (api.name || api.notes) {
        box.append(element("div", "de-meta", [api.name, api.notes].filter(Boolean).join(" · ")))
      }
      if (api.sourceFile) box.append(element("div", "de-meta", `文件 ${api.sourceFile}`))
      if (api.localPath) {
        const meta = element("div", "de-meta de-path-copy", `路径 ${api.localPath}`)
        meta.title = "双击复制路径"
        meta.addEventListener("dblclick", () => void navigator.clipboard.writeText(api.localPath ?? ""))
        box.append(meta)
      }
      for (const group of api.groups) box.append(renderGroup(api, group))
      if (!api.groups.length) box.append(element("div", "de-meta", "还没有字段。"))
    }
    return box
  }

  const renderEvidence = () => {
    const apis = [...evidence.apis].sort((a, b) => b.updatedAt - a.updatedAt)
    countEl.textContent = String(apis.length)
    collapsedCountEl.textContent = String(apis.length)
    emptyEl.hidden = apis.length > 0
    treeEl.hidden = apis.length === 0
    treeEl.innerHTML = ""
    for (const api of apis) treeEl.append(renderApi(api))
  }

  root.querySelector<HTMLElement>(".de-all")!.addEventListener("click", () => {
    openState.clear()
    for (const api of evidence.apis) {
      openState.set(`api:${api.id}`, true)
      for (const group of api.groups) openState.set(`group:${api.id}:${group.kind}`, true)
    }
    renderEvidence()
  })

  root.querySelector<HTMLElement>(".de-none")!.addEventListener("click", () => {
    openState.clear()
    for (const api of evidence.apis) openState.set(`api:${api.id}`, false)
    renderEvidence()
  })

  // ---------- 右栏 ----------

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

  const renderTools = () => {
    toolsPane.innerHTML = ""
    const head = element("div", "desk-pane-head", `TOOLS · ${info?.tools.length ?? 0} · 调用 ${toolCount}`)
    toolsPane.append(head)
    for (const tool of info?.tools ?? []) {
      const row = element("div", "desk-tool-row")
      const dot = element("span", "desk-dot")
      if (tool === lastTool) dot.classList.add(lastStatus === "error" ? "err" : lastStatus === "ok" ? "ok" : "run")
      const name = element("b", "", tool)
      const note = element("span", "desk-note")
      note.textContent = tool === lastTool ? (lastStatus === "running" ? "运行中" : lastStatus === "ok" ? "完成" : "失败") : ""
      row.append(dot, name, note)
      toolsPane.append(row)
    }
    if (!info?.tools.length) toolsPane.append(element("div", "desk-note", "未注册工具"))
  }

  const formatTokens = (value: number): string =>
    value >= 1_000_000
      ? `${(value / 1_000_000).toFixed(1)}M`
      : value >= 1000
        ? `${(value / 1000).toFixed(1)}k`
        : String(value)

  const renderMetrics = () => {
    const context = info?.model.contextWindow ?? 0
    const contextPct = context && lastPromptTokens ? Math.min(100, Math.round((lastPromptTokens / context) * 100)) : 0
    const cachePct = promptTokens ? Math.round((cachedTokens / promptTokens) * 100) : 0
    metricRounds.textContent = `${rounds} 轮`
    metricSteps.textContent = `${steps} 步`
    metricTps.textContent = `${tps ? tps.toFixed(1) : "0"} tok/s`
    metricTotal.textContent = `${formatTokens(totalTokens)} tok`
    metricCache.textContent = `缓存命中 ${cachePct}%`
    metricContext.textContent = `${contextPct}%`
  }

  const renderMCP = () => {
    mcpPane.innerHTML = ""
    if (!info?.mcp.length) {
      mcpPane.append(element("div", "desk-note", "没有配置 MCP。编辑 setting/Yake-Tool/MCPS/config.json 后重启。"))
      return
    }
    for (const server of info.mcp) {
      const card = element("div", "desk-mcp-server")
      const head = element("div", "desk-mcp-head")
      const dot = element("span", "desk-dot")
      dot.classList.add(server.ok ? "ok" : "err")
      const name = element("b", "", server.id)
      const meta = element("span", "desk-note", server.ok ? `${server.tools} tools` : "失败")
      head.append(dot, name, meta)
      card.append(head)
      if (server.error) card.append(element("div", "desk-mcp-error", server.error))
      const tools = info.tools.filter((tool) => tool.startsWith(`${server.id}__`))
      for (const tool of tools) {
        card.append(element("div", "desk-mcp-tool", tool.slice(server.id.length + 2)))
      }
      mcpPane.append(card)
    }
  }

  const renderSkills = () => {
    skillPane.innerHTML = ""
    if (!info?.skills.length) {
      skillPane.append(
        element("div", "desk-note", "没有发现 SKILL。把 skill 放到 setting/Yake-Tool/SKILLS/<name>/SKILL.md。"),
      )
      return
    }
    for (const skill of info.skills) {
      const card = element("div", "desk-skill-card")
      card.append(element("b", "", skill.name))
      if (skill.description) card.append(element("div", "desk-skill-desc", skill.description))
      card.append(element("div", "desk-skill-path", skill.id))
      skillPane.append(card)
    }
  }

  const infoGroup = (title: string, rows: Array<[string, string]>, open = false) => {
    const details = document.createElement("details")
    details.className = "desk-info-group"
    details.open = open
    const summary = document.createElement("summary")
    summary.textContent = title
    const kv = document.createElement("dl")
    kv.className = "desk-kv"
    for (const [key, value] of rows) {
      const dt = document.createElement("dt")
      dt.textContent = key
      const dd = document.createElement("dd")
      dd.textContent = value
      kv.append(dt, dd)
    }
    details.append(summary, kv)
    return details
  }

  const renderInfo = () => {
    if (!info) return
    infoPane.innerHTML = ""
    const mcpRows: Array<[string, string]> = info.mcp.length
      ? info.mcp.map((server) => [server.id, server.ok ? `${server.tools} tools` : `失败：${server.error ?? "未知"}`])
      : [["mcp", "—"]]
    infoPane.append(
      infoGroup(
        "模型",
        [
          ["provider", info.provider.name],
          ["model", info.model.id],
          ["context", contextLabel(info.model.contextWindow)],
          ["reasoning", info.model.reasoningEffort ?? "—"],
        ],
        true,
      ),
      infoGroup("代理", [
        ["state", info.proxy.enabled ? "已启用" : "直连"],
        ["url", info.proxy.url || "—"],
      ]),
      infoGroup("密钥", [
        ["state", info.keyConfigured ? "已配置" : "未配置"],
        ["source", info.keySource],
        ["preview", info.keyPreview ? `···${info.keyPreview}` : "—"],
      ]),
      infoGroup("MCP", mcpRows),
      infoGroup("提示词", [
        ["jailbreak", info.jailbreak.enabled ? (info.jailbreak.injected ? "开 · 已注入" : "开 · 无文档") : "关"],
      ]),
      infoGroup("工作台", [["workspace", info.workspace || "—"]]),
    )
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
    renderMCP()
    renderSkills()
    renderInfo()
    renderMetrics()
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((entry) => entry.classList.toggle("on", entry === tab))
      const active = tab.dataset.tab
      toolsPane.hidden = active !== "tools"
      mcpPane.hidden = active !== "mcp"
      skillPane.hidden = active !== "skill"
      infoPane.hidden = active !== "info"
    })
  })

  const view: UiView = {
    mount(next) {
      info = next
      applyLayout()
      renderAll()
      renderEvidence()
      conversation.focus()
    },

    updateInfo(next) {
      info = next
      renderAll()
    },

    evidence(file) {
      evidence = file
      renderEvidence()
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
      rounds = snapshot.messages.filter((message) => message.role === "user").length
      steps = snapshot.messages.filter((message) => message.role === "assistant").length
      totalTokens = 0
      promptTokens = 0
      lastPromptTokens = 0
      cachedTokens = 0
      runStart = 0
      runCompletion = 0
      tps = 0
      renderSessions(entries)
      renderHeader()
      renderMetrics()
    },

    event(event: AppEvent) {
      if (event.type === "status") {
        conversation.setRunning(event.state === "running")
        stateEl.textContent = event.detail ?? (event.state === "running" ? "运行中" : "空闲")
        stateEl.classList.toggle("is-running", event.state === "running")
        if (event.state === "running") {
          runStart = Date.now()
          runCompletion = 0
        } else if (runStart) {
          const elapsed = (Date.now() - runStart) / 1000
          tps = elapsed > 0 ? runCompletion / elapsed : 0
          runStart = 0
          renderMetrics()
        }
        return
      }
      if (event.type === "usage") {
        const usage = event.usage
        promptTokens += usage.prompt_tokens ?? 0
        lastPromptTokens = usage.prompt_tokens ?? lastPromptTokens
        cachedTokens += usage.prompt_tokens_details?.cached_tokens ?? 0
        totalTokens += usage.total_tokens ?? ((usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0))
        runCompletion += usage.completion_tokens ?? 0
        usageEl.textContent = totalTokens ? `tokens ${formatTokens(totalTokens)}` : ""
        renderMetrics()
        return
      }
      if (event.type === "message") {
        if (event.message.role === "user") {
          rounds += 1
          if (title === "工作台") {
            title = event.message.content.slice(0, 24) || "工作台"
            renderHeader()
          }
        } else {
          steps += 1
        }
        renderMetrics()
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
        rounds = 0
        steps = 0
        totalTokens = 0
        promptTokens = 0
        lastPromptTokens = 0
        cachedTokens = 0
        tps = 0
        usageEl.textContent = ""
        renderTools()
        renderMetrics()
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

  hideTip()
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideTip()
  })

  return view
}
