// 视图：控制台。左侧：会话 / 证据；右侧：工具 / MCP / 技能 / 信息；中间对话。
// 证据点击展开；统计在右侧“信息”分组里。

import { createConversation } from "./conversation.ts"
import type { SessionListEntry } from "./types.ts"
import type { SessionSnapshot } from "../../setting/Yake-API/session/session.ts"
import type { EvidenceApi, EvidenceFile, EvidenceGroup } from "../../setting/Yake-API/evidence/evidence.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { SkillDetail } from "../../setting/Yake-API/skill/skill.ts"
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

const TRASH = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>`

const ICONS = {
  terminal:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l6-6-6-6"/><path d="M12 19h8"/></svg>',
  browser:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18"/></svg>',
  search:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  evidence:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  plug: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6M15 2v6"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/></svg>',
  skill:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2z"/><path d="M8 3v18"/><path d="M12 8h4M12 12h4"/></svg>',
} as const

const BUILTIN_GROUPS: Array<{ id: string; label: string; icon: string; tools: string[] }> = [
  { id: "terminal", label: "终端", icon: ICONS.terminal, tools: ["shell", "write", "read", "edit", "glob", "grep"] },
  { id: "browser", label: "浏览器", icon: ICONS.browser, tools: [] },
  { id: "analyze", label: "JS 分析", icon: ICONS.search, tools: ["js_endpoints", "js_secrets", "js_beautify"] },
  { id: "search", label: "搜索", icon: ICONS.search, tools: ["websearch"] },
  { id: "evidence", label: "证据", icon: ICONS.evidence, tools: ["capture_site", "evidence_write"] },
  { id: "skill", label: "技能", icon: ICONS.skill, tools: ["skill"] },
]

function element(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function timeLabel(value: number): string {
  const date = new Date(value)
  const hh = String(date.getHours()).padStart(2, "0")
  const mm = String(date.getMinutes()).padStart(2, "0")
  return `${hh}:${mm}`
}

export function createDeskView(context: ViewContext): UiView {
  const { root, actions } = context

  root.innerHTML = `
    <div class="desk-shell">
      <header class="desk-top">
        <div class="desk-brand">Yake<span>.</span></div>
        <div class="desk-sp"></div>
        <button class="desk-chip" type="button"></button>
        <button class="desk-settings" type="button">设置</button>
      </header>

      <div class="desk-body">
        <aside class="desk-side">
          <div class="side-tabs">
            <button class="side-tab on" type="button" data-side="sessions">会话</button>
            <button class="side-tab" type="button" data-side="evidence">证据</button>
            <button class="side-search-toggle" type="button" title="搜索（Ctrl+K）">${ICONS.search}</button>
            <button class="side-collapse" type="button" title="收起左栏">‹</button>
          </div>

          <div class="side-search" hidden>
            <input class="side-search-input" type="text" placeholder="搜索当前栏…" spellcheck="false" />
            <button class="side-search-close" type="button" title="关闭搜索">×</button>
          </div>

          <div class="side-pane side-sessions">
            <div class="side-session-actions">
              <button class="side-new" type="button">＋ 新会话</button>
            </div>
            <div class="side-session-list"></div>
          </div>

          <div class="side-pane side-evidence" hidden>
            <div class="de-tree"></div>
            <div class="de-empty">还没有证据。抓包或分析接口后，证据会出现在这里。</div>
          </div>

          <div class="side-collapsed">
            <button class="side-expand" type="button" title="展开左栏">›</button>
            <span class="side-count">0</span>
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
  const chipEl = root.querySelector<HTMLButtonElement>(".desk-chip")!
  const stateEl = root.querySelector<HTMLElement>(".desk-state")!
  const usageEl = root.querySelector<HTMLElement>(".desk-usage")!
  const proxyEl = root.querySelector<HTMLElement>(".desk-proxy")!
  const modelEl = root.querySelector<HTMLElement>(".desk-model")!
  const sideTabs = [...root.querySelectorAll<HTMLButtonElement>(".side-tab")]
  const sessionsPane = root.querySelector<HTMLElement>(".side-sessions")!
  const evidencePane = root.querySelector<HTMLElement>(".side-evidence")!
  const sessionListEl = root.querySelector<HTMLElement>(".side-session-list")!
  const sideCountEl = root.querySelector<HTMLElement>(".side-count")!
  const treeEl = root.querySelector<HTMLElement>(".de-tree")!
  const emptyEl = root.querySelector<HTMLElement>(".de-empty")!
  const threadHost = root.querySelector<HTMLElement>(".desk-thread")!
  const composerHost = root.querySelector<HTMLElement>(".desk-composer")!

  const toolsPane = root.querySelector<HTMLElement>(".desk-tools")!
  const mcpPane = root.querySelector<HTMLElement>(".desk-mcp")!
  const skillPane = root.querySelector<HTMLElement>(".desk-skill")!
  const infoPane = root.querySelector<HTMLElement>(".desk-info")!
  const rightTabs = [...root.querySelectorAll<HTMLButtonElement>(".desk-tab")]
  const sideSearch = root.querySelector<HTMLElement>(".side-search")!
  const sideSearchInput = root.querySelector<HTMLInputElement>(".side-search-input")!
  const sideSearchToggle = root.querySelector<HTMLButtonElement>(".side-search-toggle")!
  const sideSearchClose = root.querySelector<HTMLButtonElement>(".side-search-close")!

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
  let activeId = ""
  let title = "工作台"
  let evidence: EvidenceFile = { version: 1, updatedAt: 0, apis: [] }
  let sessions: SessionListEntry[] = []
  const openState = new Map<string, boolean>()
  const searchState = { open: false, query: "" }

  let lastTool = ""
  let lastStatus = ""
  let toolCount = 0
  let rounds = 0
  let steps = 0
  let totalTokens = 0
  let promptTokens = 0
  let lastPromptTokens = 0
  let cachedTokens = 0
  let runStart = 0
  let runCompletion = 0
  let tps = 0

  // ---------- 布局 ----------

  let leftWidth = Number(localStorage.getItem("yake.desk.leftWidth")) || 280
  let rightWidth = Number(localStorage.getItem("yake.desk.rightWidth")) || 280
  const storedLeft = localStorage.getItem("yake.desk.leftCollapsed")
  const storedRight = localStorage.getItem("yake.desk.rightCollapsed")
  let leftCollapsed = storedLeft === "1"
  let rightCollapsed = storedRight === null ? window.innerWidth < 1080 : storedRight === "1"
  // 旧版本在窗口尺寸未就绪时可能把两栏都写成折叠；宽窗口下恢复为默认展开。
  if (leftCollapsed && rightCollapsed && window.innerWidth >= 1080) {
    leftCollapsed = false
    rightCollapsed = false
  }

  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
  const fitsChat = (): boolean =>
    window.innerWidth - (leftCollapsed ? 44 : leftWidth) - (rightCollapsed ? 44 : rightWidth) - 8 >= 420

  // 窗口变窄或旧版本存了过宽的值时，先收窄两栏，避免中栏被挤到 0 并发生叠层。
  const fitWidths = () => {
    if (window.innerWidth < 700) return
    leftWidth = clamp(leftWidth, 220, 520)
    rightWidth = clamp(rightWidth, 240, 520)
    const available = window.innerWidth - 8 - 420
    let overflow = (leftCollapsed ? 44 : leftWidth) + (rightCollapsed ? 44 : rightWidth) - available
    if (overflow <= 0) return
    if (!rightCollapsed) {
      const take = Math.min(overflow, rightWidth - 240)
      rightWidth -= take
      overflow -= take
    }
    if (overflow > 0 && !leftCollapsed) {
      const take = Math.min(overflow, leftWidth - 220)
      leftWidth -= take
      overflow -= take
    }
  }

  const applyLayout = () => {
    fitWidths()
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

  for (const splitter of root.querySelectorAll<HTMLElement>(".desk-splitter")) {
    splitter.addEventListener("mousedown", (event) => {
      event.preventDefault()
      const side = splitter.dataset.side
      if (side === "left" && leftCollapsed) return
      if (side === "right" && rightCollapsed) return
      const startX = event.clientX
      const startLeft = leftWidth
      const startRight = rightWidth
      const move = (moveEvent: MouseEvent) => {
        const room = window.innerWidth - 8 - 420
        if (side === "left") {
          const max = clamp(room - (rightCollapsed ? 44 : rightWidth), 220, 520)
          leftWidth = clamp(startLeft + (moveEvent.clientX - startX), 220, max)
        } else {
          const max = clamp(room - (leftCollapsed ? 44 : leftWidth), 240, 520)
          rightWidth = clamp(startRight - (moveEvent.clientX - startX), 240, max)
        }
        applyLayout()
      }
      const up = () => {
        document.removeEventListener("mousemove", move)
        document.removeEventListener("mouseup", up)
        saveLayout()
      }
      document.addEventListener("mousemove", move)
      document.addEventListener("mouseup", up)
    })
  }

  window.addEventListener("resize", () => {
    applyLayout()
  })

  root.querySelector<HTMLElement>(".side-collapse")!.addEventListener("click", () => {
    leftCollapsed = true
    applyLayout()
    saveLayout()
  })
  root.querySelector<HTMLElement>(".side-expand")!.addEventListener("click", () => {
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

  const showSide = (name: string) => {
    sideTabs.forEach((tab) => tab.classList.toggle("on", tab.dataset.side === name))
    sessionsPane.hidden = name !== "sessions"
    evidencePane.hidden = name !== "evidence"
    sideSearchInput.placeholder = name === "evidence" ? "搜索证据…" : "搜索会话…"
  }
  sideTabs.forEach((tab) => tab.addEventListener("click", () => showSide(tab.dataset.side ?? "sessions")))

  rightTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      rightTabs.forEach((entry) => entry.classList.toggle("on", entry === tab))
      const active = tab.dataset.tab
      toolsPane.hidden = active !== "tools"
      mcpPane.hidden = active !== "mcp"
      skillPane.hidden = active !== "skill"
      infoPane.hidden = active !== "info"
    })
  })

  // ---------- 会话 ----------

  const renderSessions = () => {
    sessionListEl.innerHTML = ""
    sideCountEl.textContent = String(sessions.length)
    const query = searchState.query.trim().toLowerCase()
    const visible = query ? sessions.filter((entry) => (entry.title || "新会话").toLowerCase().includes(query)) : sessions
    for (const entry of visible) {
      const item = element("div", `side-session${entry.id === activeId ? " on" : ""}`)
      const dot = element("span", `side-session-dot ${entry.status}`)
      const name = element("span", "side-session-name", entry.title || "新会话")
      const time = element("span", "side-session-time", timeLabel(entry.updatedAt))
      const remove = element("button", "side-session-delete") as HTMLButtonElement
      remove.type = "button"
      remove.title = "删除会话"
      remove.innerHTML = TRASH
      remove.addEventListener("click", (event) => {
        event.stopPropagation()
        if (!window.confirm(`删除会话「${entry.title || "新会话"}」？`)) return
        actions.deleteSession(entry.id)
      })
      item.append(dot, name, time, remove)
      item.addEventListener("click", () => {
        if (entry.id !== activeId) actions.switchSession(entry.id)
      })
      sessionListEl.append(item)
    }
    if (!visible.length) {
      sessionListEl.append(element("div", "side-note", query ? "没有匹配的会话。" : "还没有会话。"))
    }
  }

  root.querySelector<HTMLButtonElement>(".side-new")!.addEventListener("click", actions.reset)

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

  const textHit = (value: unknown, query: string) =>
    typeof value === "string" && value.toLowerCase().includes(query)

  const fieldHit = (field: EvidenceApi["groups"][number]["fields"][number], query: string) =>
    textHit(field.key, query) ||
    textHit(field.value, query) ||
    textHit(field.type, query) ||
    textHit(field.status, query) ||
    textHit(field.source, query) ||
    textHit(field.file, query) ||
    (field.tags ?? []).some((tag) => textHit(tag, query)) ||
    (field.search ?? []).some((term) => textHit(term, query))

  const filterApi = (api: EvidenceApi, query: string): EvidenceApi | null => {
    const metaHit = [api.method, api.path, api.url, api.name, api.notes, api.sourceFile, api.localPath, api.id].some(
      (value) => textHit(value, query),
    )
    if (metaHit) return api
    const groups = api.groups
      .map((group) => ({ ...group, fields: group.fields.filter((field) => fieldHit(field, query)) }))
      .filter((group) => group.fields.length > 0)
    return groups.length ? { ...api, groups } : null
  }

  const renderField = (
    api: EvidenceApi,
    group: EvidenceGroup,
    field: EvidenceApi["groups"][number]["fields"][number],
  ) => {
    const fieldKey = `field:${api.id}:${group.kind}:${field.key}`
    const expandable = Boolean(field.file || field.line !== undefined || field.search?.length)
    const open = expandable && isOpen(fieldKey, false)

    const wrap = element("div", "de-field-wrap")
    const row = element("div", `de-field${expandable ? " expandable" : ""}`)
    const chevron = element("span", "de-chev", expandable ? (open ? "▾" : "▸") : "")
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
    for (const tag of field.tags ?? []) tags.append(element("span", `de-tag ${TAG_CLASS(tag)}`, tag))
    row.append(chevron, key, val, tags, dot)
    row.addEventListener("dblclick", () => void navigator.clipboard.writeText(`${field.key}=${value}`))
    if (expandable) row.addEventListener("click", () => toggle(fieldKey, false))
    wrap.append(row)

    if (open) {
      const detail = element("div", "de-field-detail")
      if (field.file) {
        const line = element("div", "de-detail-row")
        const valueEl = element("span", "de-detail-value", field.file)
        valueEl.title = "双击复制路径"
        valueEl.addEventListener("dblclick", () => void navigator.clipboard.writeText(field.file ?? ""))
        line.append(element("span", "de-detail-label", "文件"), valueEl)
        detail.append(line)
      }
      if (field.line !== undefined) {
        const line = element("div", "de-detail-row")
        line.append(element("span", "de-detail-label", "行号"), element("span", "de-detail-value", `~${field.line}`))
        detail.append(line)
      }
      if (field.search?.length) {
        const line = element("div", "de-detail-row")
        const chips = element("span", "de-search-chips")
        for (const term of field.search) {
          const chip = element("button", "de-search-chip", term) as HTMLButtonElement
          chip.type = "button"
          chip.title = "点击复制搜索词"
          chip.addEventListener("click", (event) => {
            event.stopPropagation()
            void navigator.clipboard.writeText(term)
          })
          chips.append(chip)
        }
        line.append(element("span", "de-detail-label", "搜索"), chips)
        detail.append(line)
      }
      wrap.append(detail)
    }
    return wrap
  }

  const renderGroup = (api: EvidenceApi, group: EvidenceGroup, forceOpen = false) => {
    const key = `group:${api.id}:${group.kind}`
    const open = forceOpen || isOpen(key, false)
    const box = element("div", "de-group")
    const head = element("div", "de-group-head")
    head.append(
      element("span", "de-chev", open ? "▾" : "▸"),
      element("span", "de-group-label", GROUP_LABEL[group.kind] ?? group.kind),
      element("span", "de-badge", String(group.fields.length)),
    )
    head.addEventListener("click", () => toggle(key, false))
    box.append(head)
    if (open) {
      const fields = element("div", "de-fields")
      for (const field of group.fields) fields.append(renderField(api, group, field))
      box.append(fields)
    }
    return box
  }

  const renderApi = (api: EvidenceApi, forceOpen = false) => {
    const key = `api:${api.id}`
    const open = forceOpen || isOpen(key, true)
    const box = element("div", "de-api")
    const head = element("div", "de-api-head")
    head.append(
      element("span", "de-chev", open ? "▾" : "▸"),
      element("span", `de-method ${api.method.toLowerCase()}`, api.method),
      element("span", "de-path", api.path),
      element("span", "de-badge", String(fieldCount(api))),
      element("span", `de-dot ${api.status}`),
    )
    head.addEventListener("click", () => toggle(key, true))
    box.append(head)

    if (open) {
      if (api.name || api.notes) box.append(element("div", "de-meta", [api.name, api.notes].filter(Boolean).join(" · ")))
      if (api.sourceFile) box.append(element("div", "de-meta", `文件 ${api.sourceFile}`))
      if (api.localPath) {
        const meta = element("div", "de-meta de-path-copy", `路径 ${api.localPath}`)
        meta.title = "双击复制路径"
        meta.addEventListener("dblclick", () => void navigator.clipboard.writeText(api.localPath ?? ""))
        box.append(meta)
      }
      for (const group of api.groups) box.append(renderGroup(api, group, forceOpen))
      if (!api.groups.length) box.append(element("div", "de-meta", "还没有字段。"))
    }
    return box
  }

  const renderEvidence = () => {
    const query = searchState.query.trim().toLowerCase()
    const all = [...evidence.apis].sort((a, b) => b.updatedAt - a.updatedAt)
    const apis = query
      ? all.map((api) => filterApi(api, query)).filter((api): api is EvidenceApi => api !== null)
      : all
    emptyEl.textContent = query ? "没有匹配的证据。" : "还没有证据。抓包或分析接口后，证据会出现在这里。"
    emptyEl.hidden = apis.length > 0
    treeEl.hidden = apis.length === 0
    treeEl.innerHTML = ""
    for (const api of apis) treeEl.append(renderApi(api, Boolean(query)))
    sideCountEl.textContent = String(sessions.length)
  }

  // ---------- 侧栏搜索 ----------

  const applySearch = () => {
    renderSessions()
    renderEvidence()
  }

  const setSearchOpen = (open: boolean) => {
    searchState.open = open
    if (open && leftCollapsed) {
      leftCollapsed = false
      applyLayout()
      saveLayout()
    }
    sideSearch.hidden = !open
    sideSearchToggle.classList.toggle("on", open)
    if (open) {
      sideSearchInput.focus()
      sideSearchInput.select()
      return
    }
    sideSearchInput.value = ""
    if (searchState.query) {
      searchState.query = ""
      applySearch()
    }
  }

  sideSearchToggle.addEventListener("click", () => setSearchOpen(!searchState.open))
  sideSearchClose.addEventListener("click", () => setSearchOpen(false))
  sideSearchInput.addEventListener("input", () => {
    searchState.query = sideSearchInput.value
    applySearch()
  })
  sideSearchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault()
      setSearchOpen(false)
    }
  })
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault()
      setSearchOpen(true)
      return
    }
    if (event.key === "Escape" && searchState.open) setSearchOpen(false)
  })

  // ---------- 工具 / MCP / 技能 / 信息 ----------

  const formatTokens = (value: number): string =>
    value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value)

  const openToolGroups = new Set<string>()

  const renderTools = () => {
    toolsPane.innerHTML = ""
    const all = info?.tools ?? []
    toolsPane.append(element("div", "desk-pane-head", `${all.length} tools · 调用 ${toolCount}`))

    const groups: Array<{ id: string; label: string; icon: string; tools: string[] }> = []
    for (const group of BUILTIN_GROUPS) {
      if (!group.tools.length) continue
      const tools = all.filter((tool) => group.tools.includes(tool))
      if (tools.length) groups.push({ ...group, tools })
    }
    for (const server of info?.mcp ?? []) {
      const tools = all.filter((tool) => tool.startsWith(`${server.id}__`))
      if (!tools.length) continue
      groups.push({
        id: `mcp:${server.id}`,
        label: server.id === "camoufox" ? "浏览器" : server.id,
        icon: server.id === "camoufox" ? ICONS.browser : ICONS.plug,
        tools,
      })
    }
    const covered = new Set(groups.flatMap((group) => group.tools))
    const rest = all.filter((tool) => !covered.has(tool))
    if (rest.length) groups.push({ id: "other", label: "其他", icon: ICONS.plug, tools: rest })

    if (!groups.length) {
      toolsPane.append(element("div", "desk-note", "未注册工具"))
      return
    }

    for (const group of groups) {
      const open = openToolGroups.has(group.id)
      const box = element("div", `tool-group${open ? " open" : ""}`)
      const head = element("div", "tool-group-head")
      const icon = element("span", "tool-icon")
      icon.innerHTML = group.icon
      const label = element("span", "tool-group-label", group.label)
      const count = element("span", "tool-group-count", String(group.tools.length))
      const dot = element("span", "desk-dot")
      if (lastTool && group.tools.includes(lastTool)) {
        dot.classList.add(lastStatus === "error" ? "err" : lastStatus === "ok" ? "ok" : "run")
      }
      const chev = element("span", "tool-chev", open ? "▾" : "▸")
      head.append(icon, label, count, dot, chev)
      head.addEventListener("click", () => {
        if (open) openToolGroups.delete(group.id)
        else openToolGroups.add(group.id)
        renderTools()
      })
      box.append(head)
      if (open) {
        const list = element("div", "tool-group-list")
        for (const tool of group.tools) list.append(element("div", "tool-group-item", tool))
        box.append(list)
      }
      toolsPane.append(box)
    }
  }

  const renderMCP = () => {
    mcpPane.innerHTML = ""
    const bar = element("div", "desk-mcp-actions")
    const reload = element("button", "mcp-reload", "重新连接") as HTMLButtonElement
    reload.type = "button"
    reload.addEventListener("click", () => {
      reload.disabled = true
      reload.textContent = "连接中…"
      actions.reloadMcp()
    })
    bar.append(reload)
    mcpPane.append(bar)

    if (!info?.mcp.length) {
      mcpPane.append(element("div", "desk-note", "没有配置 MCP。编辑 setting/Yake-Tool/MCPS/config.json 后重启。"))
      return
    }
    for (const server of info.mcp) {
      const card = element("div", "desk-mcp-server")
      const head = element("div", "desk-mcp-head")
      const dot = element("span", "desk-dot")
      dot.classList.add(server.ok ? "ok" : "err")
      head.append(dot, element("b", "", server.id), element("span", "desk-note", server.ok ? `${server.tools} tools` : "失败"))
      card.append(head)
      if (server.error) {
        card.append(element("div", "desk-mcp-error", server.error))
        card.append(element("div", "desk-note", "确认命令与 PYTHONPATH 后可点上方「重新连接」。"))
      }
      const serverTools = info.tools.filter((entry) => entry.startsWith(`${server.id}__`))
      if (serverTools.length) {
        const details = document.createElement("details")
        details.className = "desk-mcp-tools"
        details.append(element("summary", "", `${serverTools.length} 个工具`))
        for (const tool of serverTools) details.append(element("div", "desk-mcp-tool", tool.slice(server.id.length + 2)))
        card.append(details)
      }
      mcpPane.append(card)
    }
  }

  const openSkills = new Set<string>()
  const skillCache = new Map<string, SkillDetail>()

  const renderSkills = () => {
    skillPane.innerHTML = ""
    const bar = element("div", "desk-skill-actions")
    const reload = element("button", "mcp-reload", "重新扫描") as HTMLButtonElement
    reload.type = "button"
    reload.addEventListener("click", () => {
      reload.disabled = true
      reload.textContent = "扫描中…"
      actions.reloadSkills()
    })
    bar.append(reload, element("span", "desk-note", `${info?.skills.length ?? 0} 个 skill`))
    skillPane.append(bar)

    if (!info?.skills.length) {
      skillPane.append(
        element(
          "div",
          "desk-note",
          "没有发现 SKILL。支持 SKILLS/<name>/SKILL.md、SKILLS/<name>/<name>.md、SKILLS/<name>.md，也可放到 <workspace>/.Yake/skills/。",
        ),
      )
      return
    }

    for (const skill of info.skills) {
      const card = element("div", "desk-skill-card")
      card.tabIndex = 0
      const head = element("div", "desk-skill-head")
      head.append(element("b", "", skill.name))
      head.append(element("span", `desk-skill-badge ${skill.source}`, skill.source === "workspace" ? "工作区" : "全局"))
      card.append(head)
      if (skill.description) card.append(element("div", "desk-skill-desc", skill.description))
      card.append(element("div", "desk-skill-path", `@${skill.id}`))
      card.append(
        element(
          "div",
          "desk-skill-path",
          `${skill.files.length} 个附带文件 · ${skill.dir}`,
        ),
      )

      if (openSkills.has(skill.id)) {
        const cached = skillCache.get(skill.id)
        const body = element("pre", "desk-skill-body", cached?.content ?? "加载中…")
        card.append(body)
        if (!cached) {
          void actions.readSkill(skill.id).then((result) => {
            if (!result.ok) {
              body.textContent = result.error
              return
            }
            skillCache.set(skill.id, result.skill)
            body.textContent = result.skill.content
            if (result.skill.files.length) {
              card.append(
                element("div", "desk-skill-files", result.skill.files.slice(0, 20).join("\n")),
              )
            }
          })
        } else if (cached.files.length) {
          card.append(element("div", "desk-skill-files", cached.files.slice(0, 20).join("\n")))
        }
      }

      const toggle = () => {
        if (openSkills.has(skill.id)) openSkills.delete(skill.id)
        else openSkills.add(skill.id)
        renderSkills()
      }
      card.addEventListener("click", (event) => {
        if ((event.target as HTMLElement).closest(".desk-skill-body, .desk-skill-files")) return
        toggle()
      })
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          toggle()
        }
      })
      skillPane.append(card)
    }
  }

  const renderMetrics = () => {
    const context = info?.model.contextWindow ?? 0
    const contextPct = context && lastPromptTokens ? Math.min(100, Math.round((lastPromptTokens / context) * 100)) : 0
    const cachePct = promptTokens ? Math.round((cachedTokens / promptTokens) * 100) : 0
    const set = (selector: string, value: string) => {
      const node = infoPane.querySelector<HTMLElement>(selector)
      if (node) node.textContent = value
    }
    set(".m-rounds", `${rounds} 轮`)
    set(".m-steps", `${steps} 步`)
    set(".m-tps", `${tps ? tps.toFixed(1) : "0"} tok/s`)
    set(".m-total", `${formatTokens(totalTokens)} tok`)
    set(".m-cache", `缓存命中 ${cachePct}%`)
    set(".m-context", `${contextPct}%`)
  }

  const infoGroup = (title: string, rows: Array<[string, string]>, open = false) => {
    const details = document.createElement("details")
    details.className = "desk-info-group"
    details.open = open
    details.append(element("summary", "", title))
    const kv = document.createElement("dl")
    kv.className = "desk-kv"
    for (const [key, value] of rows) kv.append(element("dt", "", key), element("dd", "", value))
    details.append(kv)
    return details
  }

  const statsGroup = () => {
    const details = document.createElement("details")
    details.className = "desk-info-group"
    details.open = true
    details.append(element("summary", "", "统计"))
    const rows: Array<[string, string[]]> = [
      ["轮 / 步", ["m-rounds", "m-steps"]],
      ["速度", ["m-tps"]],
      ["tokens", ["m-total"]],
      ["缓存", ["m-cache"]],
      ["上下文", ["m-context"]],
    ]
    for (const [label, classes] of rows) {
      const row = element("div", "stat-row")
      row.append(element("span", "stat-label", label))
      for (const cls of classes) row.append(element("b", `stat-value ${cls}`, "0"))
      details.append(row)
    }
    return details
  }

  const renderInfo = () => {
    if (!info) return
    infoPane.innerHTML = ""
    infoPane.append(
      statsGroup(),
      infoGroup(
        "模型",
        [
          ["provider", info.provider.name],
          ["model", info.model.id],
          ["context", info.model.contextWindow ? formatTokens(info.model.contextWindow) : "—"],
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
      infoGroup(
        "MCP",
        info.mcp.length
          ? info.mcp.map((server) => [server.id, server.ok ? `${server.tools} tools` : `失败：${server.error ?? "未知"}`])
          : [["mcp", "—"]],
      ),
      infoGroup("提示词", [
        ["jailbreak", info.jailbreak.enabled ? (info.jailbreak.injected ? "开 · 已注入" : "开 · 无文档") : "关"],
      ]),
      infoGroup("工作台", [["workspace", info.workspace || "—"]]),
    )
    renderMetrics()
  }

  const renderHeader = () => {
    if (!info) return
    chipEl.textContent = `${info.model.name} · ${formatTokens(info.model.contextWindow ?? 0)}`
    const proxy = info.proxy.enabled ? info.proxy.url : "直连"
    proxyEl.textContent = `proxy ${proxy}`
    modelEl.textContent = info.model.id
    proxyEl.title = info.proxy.enabled ? info.proxy.url : "未启用代理"
  }

  const renderAll = () => {
    renderHeader()
    renderSessions()
    renderTools()
    renderMCP()
    renderSkills()
    renderInfo()
  }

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
      renderHeader()
      renderTools()
      renderMCP()
      renderSkills()
      renderInfo()
    },

    evidence(file, sessionId) {
      if (sessionId && sessionId !== activeId) return
      evidence = file
      renderEvidence()
    },

    session(snapshot: SessionSnapshot, entries: SessionListEntry[], draft?: string, evidenceFile?: EvidenceFile) {
      activeId = snapshot.id
      if (evidenceFile) evidence = evidenceFile
      title = snapshot.title || "工作台"
      sessions = entries
      conversation.reset()
      for (const message of snapshot.messages) conversation.apply({ type: "message", message })
      conversation.setRunning(snapshot.status === "running")
      if (draft !== undefined) conversation.setDraft(draft)
      stateEl.textContent = snapshot.status === "running" ? "运行中" : "空闲"
      stateEl.classList.toggle("is-running", snapshot.status === "running")
      rounds = snapshot.messages.filter((message) => message.role === "user").length
      steps = snapshot.messages.filter((message) => message.role === "assistant").length
      totalTokens = snapshot.metrics.totalTokens
      promptTokens = snapshot.metrics.promptTokens
      lastPromptTokens = snapshot.metrics.lastPromptTokens
      cachedTokens = snapshot.metrics.cachedTokens
      tps = snapshot.metrics.tps
      runStart = 0
      runCompletion = 0
      usageEl.textContent = totalTokens ? `tokens ${formatTokens(totalTokens)}` : ""
      renderSessions()
      renderEvidence()
      renderMetrics()
    },

    event(event: AppEvent) {
      if (event.type === "status") {
        conversation.setRunning(event.state === "running")
        stateEl.textContent = event.detail ?? (event.state === "running" ? "运行中" : "空闲")
        stateEl.classList.toggle("is-running", event.state === "running")
        if (event.state !== "running") renderMetrics()
        return
      }
      if (event.type === "metrics") {
        totalTokens = event.metrics.totalTokens
        promptTokens = event.metrics.promptTokens
        lastPromptTokens = event.metrics.lastPromptTokens
        cachedTokens = event.metrics.cachedTokens
        tps = event.metrics.tps
        usageEl.textContent = totalTokens ? `tokens ${formatTokens(totalTokens)}` : ""
        renderMetrics()
        return
      }
      if (event.type === "usage") {
        return
      }
      if (event.type === "message") {
        if (event.message.role === "user") {
          rounds += 1
          if (title === "工作台") title = event.message.content.slice(0, 24) || "工作台"
        } else {
          steps += 1
        }
        renderSessions()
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

  chipEl.addEventListener("click", actions.openSettings)
  root.querySelector<HTMLButtonElement>(".desk-settings")!.addEventListener("click", actions.openSettings)
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideTip()
  })

  return view
}
