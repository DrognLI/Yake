// 渲染进程入口：装配视图、设置弹窗与主进程事件。
// 视图只换渲染层，不改变模型、会话、工具与代理。

import { createSettingsDialog } from "./settings-dialog.ts"
import { createBlueprintView } from "./view-blueprint.ts"
import { createDeskView } from "./view-desk.ts"
import type { AppInfo, AppEvent, EvidenceFile, SessionListEntry } from "./types.ts"
import type { SessionSnapshot } from "../../setting/Yake-API/session/session.ts"
import type { UiView, ViewActions } from "./view.ts"

type SessionState = {
  session: SessionSnapshot
  sessions: SessionListEntry[]
  evidence?: EvidenceFile
}

const root = document.getElementById("app")
if (!root) throw new Error("缺少 #app 根节点")

const styleLink = document.getElementById("view-style") as HTMLLinkElement | null

let view: UiView | null = null
let currentView = ""

const dialog = createSettingsDialog(document.body, {
  save: async (patch) => {
    const result = await window.yake.update(patch)
    if (!result.ok) {
      view?.event({ type: "error", message: result.error })
      return false
    }
    applyInfo(result.info)
    return true
  },
  clearKey: async () => {
    const result = await window.yake.update({ apiKey: "" })
    if (!result.ok) {
      view?.event({ type: "error", message: result.error })
      return false
    }
    applyInfo(result.info)
    return true
  },
  testProxy: async (url) => {
    const result = await window.yake.testProxy(url)
    if (result.ok) return result.status
    return {
      ok: false,
      url,
      quality: "unknown",
      flags: {},
      probes: { ok: 0, total: 0 },
      checkedAt: Date.now(),
      error: result.error,
    }
  },
})

const actions: ViewActions = {
  send: (text) => {
    void window.yake.prompt(text).then((result) => {
      if (!result.ok) view?.event({ type: "error", message: result.error })
    })
  },
  stop: () => {
    void window.yake.stop()
  },
  reset: () => {
    void window.yake.reset()
  },
  setModel: (modelId) => {
    void window.yake.update({ model: modelId }).then((result) => {
      if (result.ok) applyInfo(result.info)
      else view?.event({ type: "error", message: result.error })
    })
  },
  openSettings: () => dialog.open(),
  switchSession: (id) => {
    void window.yake.switchSession(id)
  },
  deleteSession: (id) => {
    void window.yake.deleteSession(id)
  },
  reloadMcp: () => {
    void window.yake.reloadMcp().then((result) => {
      if (result.ok) applyInfo(result.info)
      else view?.event({ type: "error", message: result.error })
    })
  },
  reloadSkills: () => {
    void window.yake.reloadSkills().then((result) => {
      if (result.ok) applyInfo(result.info)
      else view?.event({ type: "error", message: result.error })
    })
  },
  readSkill: (id) => window.yake.readSkill(id),
  branch: (messageId) => {
    void window.yake.branchSession(messageId)
  },
  revert: (messageId) => {
    void window.yake.revertMessage(messageId)
  },
}

function createView(name: string): UiView {
  if (name === "blueprint") return createBlueprintView({ root: root!, actions })
  return createDeskView({ root: root!, actions })
}

function applyInfo(info: AppInfo, state?: SessionState): void {
  dialog.update(info)

  if (info.ui.view !== currentView) {
    currentView = info.ui.view
    document.body.dataset.view = currentView
    if (styleLink) styleLink.href = `./view-${currentView}.css`
    root!.innerHTML = ""
    view = createView(currentView)
    view.mount(info)

    // 切换视图后回放主进程里的会话，避免丢失上下文。
    const mounted = view
    if (state) {
      mounted.session(state.session, state.sessions, undefined, state.evidence)
      return
    }
    void window.yake.session().then((next) => {
      if (view !== mounted) return
      mounted.session(next.session, next.sessions)
    })
    void window.yake.evidence().then((file) => {
      if (view !== mounted) return
      mounted.evidence(file)
    })
    return
  }

  view?.updateInfo(info)
}

window.yake.onEvent((event: AppEvent) => {
  if (event.type === "info") {
    applyInfo(event.info)
    return
  }
  if (event.type === "session") {
    view?.session(event.snapshot, event.sessions, event.draft, event.evidence)
    return
  }
  if (event.type === "evidence") {
    view?.evidence(event.evidence, event.sessionId)
    return
  }
  view?.event(event)
})

async function boot(): Promise<void> {
  const initial = await window.yake.bootstrap()
  applyInfo(initial.info, {
    session: initial.session,
    sessions: initial.sessions,
    evidence: initial.evidence,
  })
  view?.focus()
}

void boot().catch((error: unknown) => {
  view?.event({ type: "error", message: error instanceof Error ? error.message : String(error) })
})
