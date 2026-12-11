// 渲染进程入口：装配视图、设置弹窗与主进程事件。
// 视图只换渲染层，不改变模型、会话、工具与代理。

import { createSettingsDialog } from "./settings-dialog.ts"
import { createBlueprintView } from "./view-blueprint.ts"
import { createCaseView } from "./view-case.ts"
import { createDeskView } from "./view-desk.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { UiView, ViewActions } from "./view.ts"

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
}

function createView(name: string): UiView {
  if (name === "blueprint") return createBlueprintView({ root: root!, actions })
  if (name === "desk") return createDeskView({ root: root!, actions })
  return createCaseView({ root: root!, actions })
}

function applyInfo(info: AppInfo): void {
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
    void window.yake.session().then((snapshot) => {
      if (view !== mounted) return
      for (const message of snapshot.messages) mounted.event({ type: "message", message })
      mounted.event({ type: "status", state: snapshot.status })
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
  view?.event(event)
})

async function boot(): Promise<void> {
  const initial = await window.yake.bootstrap()
  applyInfo(initial.info)
  view?.focus()
}

void boot().catch((error: unknown) => {
  view?.event({ type: "error", message: error instanceof Error ? error.message : String(error) })
})
