// 会话渲染引擎：消息流、思考过程、工具卡片、输入区。
// 三套视图共用这套 DOM 与事件处理，只由各自的 CSS 改变外观。

import type { UiMessage } from "../../setting/Yake-API/session/session.ts"
import type { AppEvent } from "./types.ts"
import { renderMarkdown } from "./markdown.ts"

export type ConversationOptions = {
  placeholder: string
  hint: string
  emptyTitle: string
  emptyText: string
  onSend: (text: string) => void
  onStop: () => void
  onBranch: (messageId: string) => void
  onRevert: (messageId: string) => void
}

export type Conversation = {
  thread: HTMLElement
  composer: HTMLElement
  apply: (event: AppEvent) => boolean
  setRunning: (running: boolean) => void
  setDraft: (text: string) => void
  reset: () => void
  focus: () => void
}

type ToolNode = {
  root: HTMLElement
  dot: HTMLElement
  status: HTMLElement
  time: HTMLElement
  output: HTMLElement
  outputDetails: HTMLDetailsElement
}

type MessageNode = {
  root: HTMLElement
  content: HTMLElement
  createdAt: number
  role: "user" | "assistant"
  raw: string
  renderTimer?: number
  reasoning?: HTMLDetailsElement
  reasoningText?: HTMLElement
  tools?: HTMLElement
  pending?: HTMLElement
  toolNodes: Map<string, ToolNode>
}

const EMPTY = (title: string, text: string) => `
  <div class="empty">
    <div class="empty-mark">Y</div>
    <h1>${title}</h1>
    <p>${text}</p>
    <div class="empty-hints">
      <span>分析 APK 里的风控 SDK 与设备指纹</span>
      <span>整理抓包，定位签名与加密参数</span>
      <span>对比两个版本的检测逻辑差异</span>
    </div>
  </div>
`

function nearBottom(element: HTMLElement): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight < 120
}

export function createConversation(options: ConversationOptions): Conversation {
  const thread = document.createElement("div")
  thread.className = "thread"
  thread.innerHTML = EMPTY(options.emptyTitle, options.emptyText)

  const composer = document.createElement("div")
  composer.className = "composer"
  composer.innerHTML = `
    <div class="composer-inner">
      <textarea class="composer-input" rows="2" placeholder="${options.placeholder}"></textarea>
      <div class="composer-actions">
        <span class="composer-hint">${options.hint}</span>
        <button class="composer-send" type="button">发送</button>
        <button class="composer-stop" type="button" hidden>停止</button>
      </div>
    </div>
  `

  const input = composer.querySelector<HTMLTextAreaElement>(".composer-input")!
  const sendButton = composer.querySelector<HTMLButtonElement>(".composer-send")!
  const stopButton = composer.querySelector<HTMLButtonElement>(".composer-stop")!

  const nodes = new Map<string, MessageNode>()
  let lastAssistant: MessageNode | null = null
  let running = false

  const clearEmpty = () => {
    thread.querySelector(".empty")?.remove()
  }

  const scrollIfNeeded = (stick: boolean) => {
    if (stick) thread.scrollTop = thread.scrollHeight
  }

  const createMessage = (message: UiMessage): MessageNode => {
    const root = document.createElement("article")
    root.className = `msg ${message.role}`
    root.dataset.messageId = message.id

    const role = document.createElement("div")
    role.className = "msg-role"
    role.textContent = message.role === "user" ? "你" : "Yake"
    root.append(role)

    if (message.role === "user") {
      const body = document.createElement("div")
      body.className = "msg-body"
      root.append(body)
      thread.append(root)
      return {
        root,
        content: body,
        createdAt: message.createdAt,
        role: "user",
        raw: message.content,
        toolNodes: new Map(),
      }
    }

    const reasoning = document.createElement("details")
    reasoning.className = "reasoning"
    reasoning.hidden = true
    const summary = document.createElement("summary")
    summary.textContent = "思考过程"
    const reasoningText = document.createElement("pre")
    reasoning.append(summary, reasoningText)

    const content = document.createElement("div")
    content.className = "msg-content md"

    const pending = document.createElement("div")
    pending.className = "msg-pending"
    pending.hidden = true
    pending.innerHTML = `<span class="pending-dot"></span><span class="pending-dot"></span><span class="pending-dot"></span><span class="pending-text">等待模型响应…</span>`

    const tools = document.createElement("div")
    tools.className = "tools"

    root.append(reasoning, content, pending, tools)
    thread.append(root)
    return {
      root,
      content,
      createdAt: message.createdAt,
      role: "assistant",
      raw: message.content,
      reasoning,
      reasoningText,
      tools,
      pending,
      toolNodes: new Map(),
    }
  }

  const createTool = (node: MessageNode, callId: string, name: string, input: string): ToolNode => {
    const root = document.createElement("div")
    root.className = "tool"

    const head = document.createElement("div")
    head.className = "tool-head"
    const dot = document.createElement("span")
    dot.className = "tool-dot running"
    const label = document.createElement("span")
    label.className = "tool-name"
    label.textContent = name
    const status = document.createElement("span")
    status.className = "tool-status"
    status.textContent = "运行中"
    const time = document.createElement("span")
    time.className = "tool-time"
    head.append(dot, label, status, time)

    const argsDetails = document.createElement("details")
    const argsSummary = document.createElement("summary")
    argsSummary.textContent = "参数"
    const args = document.createElement("pre")
    args.className = "tool-args"
    args.textContent = input || "{}"
    argsDetails.append(argsSummary, args)

    const outputDetails = document.createElement("details")
    const outputSummary = document.createElement("summary")
    outputSummary.textContent = "输出"
    const output = document.createElement("pre")
    output.className = "tool-output"
    outputDetails.append(outputSummary, output)

    root.append(head, argsDetails, outputDetails)
    node.tools?.append(root)

    const toolNode: ToolNode = { root, dot, status, time, output, outputDetails }
    node.toolNodes.set(callId, toolNode)
    return toolNode
  }

  const renderNode = (node: MessageNode) => {
    if (node.renderTimer !== undefined) {
      clearTimeout(node.renderTimer)
      node.renderTimer = undefined
    }
    if (node.role === "assistant") renderMarkdown(node.content, node.raw)
  }

  const scheduleRender = (node: MessageNode) => {
    if (node.renderTimer !== undefined) return
    node.renderTimer = window.setTimeout(() => {
      node.renderTimer = undefined
      renderNode(node)
    }, 80)
  }

  const autoGrow = () => {
    input.style.height = "auto"
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`
  }

  const refreshButtons = () => {
    sendButton.disabled = running || !input.value.trim()
  }

  const submit = () => {
    const text = input.value.trim()
    if (!text || running) return
    input.value = ""
    autoGrow()
    refreshButtons()
    options.onSend(text)
  }

  input.addEventListener("input", () => {
    autoGrow()
    refreshButtons()
  })

  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return
    event.preventDefault()
    submit()
  })

  sendButton.addEventListener("click", submit)
  stopButton.addEventListener("click", () => options.onStop())
  autoGrow()
  refreshButtons()

  const formatTime = (value: number): string => {
    const date = new Date(value)
    const now = new Date()
    const hh = String(date.getHours()).padStart(2, "0")
    const mm = String(date.getMinutes()).padStart(2, "0")
    return date.toDateString() === now.toDateString()
      ? `今天 ${hh}:${mm}`
      : `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`
  }

  let menu: HTMLElement | null = null
  const closeMenu = () => {
    menu?.remove()
    menu = null
  }

  const openMenu = (event: MouseEvent, messageId: string) => {
    closeMenu()
    const node = nodes.get(messageId)
    if (!node) return

    const box = document.createElement("div")
    box.className = "msg-menu"
    const time = document.createElement("div")
    time.className = "msg-menu-time"
    time.textContent = formatTime(node.createdAt)
    box.append(time)

    const item = (label: string, action: () => void) => {
      const button = document.createElement("button")
      button.type = "button"
      button.textContent = label
      button.addEventListener("click", () => {
        closeMenu()
        action()
      })
      box.append(button)
    }

    item("复制消息", () => {
      const text = node.content.textContent ?? ""
      void navigator.clipboard.writeText(text).catch(() => {
        const area = document.createElement("textarea")
        area.value = text
        document.body.append(area)
        area.select()
        document.execCommand("copy")
        area.remove()
      })
    })
    item("从此消息创建新会话", () => options.onBranch(messageId))
    item("撤销此消息", () => options.onRevert(messageId))

    box.style.left = `${event.clientX}px`
    box.style.top = `${event.clientY}px`
    document.body.append(box)
    const rect = box.getBoundingClientRect()
    box.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`
    box.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`
    menu = box
  }

  thread.addEventListener("contextmenu", (event) => {
    const element = (event.target as HTMLElement).closest(".msg") as HTMLElement | null
    const messageId = element?.dataset.messageId
    if (!messageId) return
    event.preventDefault()
    openMenu(event, messageId)
  })

  document.addEventListener("mousedown", (event) => {
    if (menu && !menu.contains(event.target as Node)) closeMenu()
  })
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu()
  })
  thread.addEventListener("scroll", closeMenu)

  const upsert = (message: UiMessage) => {
    clearEmpty()
    const existing = nodes.get(message.id)
    if (existing) {
      if (message.role === "assistant") {
        existing.raw = message.content
        renderNode(existing)
        if (existing.pending && message.content) existing.pending.hidden = true
      } else if (message.content) {
        existing.content.textContent = message.content
      }
      return
    }
    const node = createMessage(message)
    nodes.set(message.id, node)
    if (message.role === "assistant") lastAssistant = node

    // 回放快照时补齐正文、思考与工具结果。
    if (message.role === "user" && message.content) node.content.textContent = message.content
    if (message.role === "assistant") {
      renderNode(node)
      if (node.pending) node.pending.hidden = !running || Boolean(message.content)
    }
    if (message.reasoning && node.reasoning && node.reasoningText) {
      node.reasoning.hidden = false
      node.reasoningText.textContent = message.reasoning
    }
    for (const tool of message.tools) {
      const toolNode = createTool(node, tool.callId, tool.name, tool.input)
      toolNode.dot.className = `tool-dot ${tool.status}`
      toolNode.status.textContent = tool.status === "running" ? "运行中" : tool.status === "ok" ? "完成" : "失败"
      toolNode.status.classList.toggle("is-error", tool.status === "error")
      toolNode.time.textContent = tool.durationMs !== undefined ? `${tool.durationMs} ms` : ""
      if (tool.output !== undefined) toolNode.output.textContent = tool.output
      if (tool.status === "error") toolNode.outputDetails.open = true
    }

    thread.scrollTop = thread.scrollHeight
  }

  return {
    thread,
    composer,

    apply(event) {
      switch (event.type) {
        case "message":
          upsert(event.message)
          return true
        case "text-delta": {
          const node = nodes.get(event.messageId)
          if (node) {
            const stick = nearBottom(thread)
            node.raw += event.text
            if (node.pending) node.pending.hidden = true
            scheduleRender(node)
            scrollIfNeeded(stick)
          }
          return true
        }
        case "reasoning-delta": {
          const node = nodes.get(event.messageId)
          if (node?.reasoning && node.reasoningText) {
            node.reasoning.hidden = false
            if (node.pending) node.pending.hidden = true
            const stick = nearBottom(thread)
            node.reasoningText.append(document.createTextNode(event.text))
            scrollIfNeeded(stick)
          }
          return true
        }
        case "tool-start": {
          const node = nodes.get(event.messageId)
          if (node) {
            const stick = nearBottom(thread)
            if (node.pending) node.pending.hidden = true
            createTool(node, event.callId, event.name, event.input)
            scrollIfNeeded(stick)
          }
          return true
        }
        case "tool-end": {
          const node = nodes.get(event.messageId)
          const tool = node?.toolNodes.get(event.callId)
          if (tool) {
            const stick = nearBottom(thread)
            tool.dot.className = `tool-dot ${event.status}`
            tool.status.textContent = event.status === "ok" ? "完成" : "失败"
            tool.status.classList.toggle("is-error", event.status === "error")
            tool.time.textContent = `${event.durationMs} ms`
            tool.output.textContent = event.output
            if (event.status === "error") tool.outputDetails.open = true
            scrollIfNeeded(stick)
          }
          return true
        }
        case "error": {
          const notice = document.createElement("div")
          notice.className = "notice error"
          notice.textContent = event.message
          thread.append(notice)
          thread.scrollTop = thread.scrollHeight
          return true
        }
        case "reset": {
          for (const node of nodes.values()) {
            if (node.renderTimer !== undefined) clearTimeout(node.renderTimer)
          }
          nodes.clear()
          lastAssistant = null
          thread.innerHTML = EMPTY(options.emptyTitle, options.emptyText)
          return true
        }
        default:
          return false
      }
    },

    setRunning(next) {
      running = next
      stopButton.hidden = !next
      sendButton.hidden = next
      refreshButtons()
      for (const node of nodes.values()) node.root.classList.remove("is-streaming")
      if (next && lastAssistant) lastAssistant.root.classList.add("is-streaming")
      if (!next) {
        for (const node of nodes.values()) if (node.pending) node.pending.hidden = true
      }
      if (!next) {
        for (const node of nodes.values()) {
          if (node.role === "assistant") renderNode(node)
        }
        input.focus()
      }
    },

    setDraft(text) {
      input.value = text
      autoGrow()
      refreshButtons()
      input.focus()
    },

    reset() {
      for (const node of nodes.values()) {
        if (node.renderTimer !== undefined) clearTimeout(node.renderTimer)
      }
      nodes.clear()
      lastAssistant = null
      thread.innerHTML = EMPTY(options.emptyTitle, options.emptyText)
    },

    focus() {
      input.focus()
    },
  }
}
