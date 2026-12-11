// 主进程与渲染进程之间的 IPC 通道。
// 通道只做参数校验与转发，业务逻辑留在各自的功能模块里。

import { ipcMain } from "electron"
import type { AppContainer, AppInfo, SettingsPatch } from "../app/app.ts"
import type { SessionEvent } from "../session/session.ts"

export type AppEvent = SessionEvent | { type: "info"; info: AppInfo }

export const IPC = {
  bootstrap: "yake:bootstrap",
  prompt: "yake:prompt",
  stop: "yake:stop",
  reset: "yake:reset",
  update: "yake:update",
  proxyTest: "yake:proxy-test",
  session: "yake:session",
} as const

export type IpcOk<T = object> = { ok: true } & T
export type IpcErr = { ok: false; error: string }

function sanitizePatch(value: unknown): SettingsPatch {
  if (!value || typeof value !== "object") return {}
  const patch = value as Record<string, unknown>
  const next: SettingsPatch = {}
  if (typeof patch.model === "string" && patch.model.trim()) next.model = patch.model.trim()
  if (typeof patch.provider === "string" && patch.provider.trim()) next.provider = patch.provider.trim()
  if (typeof patch.jailbreak === "boolean") next.jailbreak = patch.jailbreak
  if (typeof patch.apiKey === "string") next.apiKey = patch.apiKey
  if (typeof patch.max_steps === "number" && Number.isFinite(patch.max_steps) && patch.max_steps > 0) {
    next.max_steps = Math.floor(patch.max_steps)
  }
  if (patch.ui_view === "blueprint" || patch.ui_view === "case" || patch.ui_view === "desk") {
    next.ui_view = patch.ui_view
  }
  if (patch.proxy && typeof patch.proxy === "object") {
    const proxy = patch.proxy as Record<string, unknown>
    const value: { enabled?: boolean; url?: string } = {}
    if (typeof proxy.enabled === "boolean") value.enabled = proxy.enabled
    if (typeof proxy.url === "string") value.url = proxy.url.trim()
    next.proxy = value
  }
  return next
}

export function registerIpc(container: AppContainer, publish: (event: AppEvent) => void): void {
  ipcMain.handle(IPC.bootstrap, () => ({ info: container.info(), session: container.session.snapshot() }))

  ipcMain.handle(IPC.prompt, (_event, text: unknown): IpcOk | IpcErr => {
    if (typeof text !== "string" || !text.trim()) return { ok: false, error: "消息不能为空" }
    void container.prompt(text.trim())
    return { ok: true }
  })

  ipcMain.handle(IPC.stop, (): IpcOk => {
    container.stop()
    return { ok: true }
  })

  ipcMain.handle(IPC.reset, (): IpcOk => {
    container.reset()
    return { ok: true }
  })

  ipcMain.handle(IPC.update, async (_event, patch: unknown): Promise<IpcOk<{ info: AppInfo }> | IpcErr> => {
    try {
      const info = await container.update(sanitizePatch(patch))
      publish({ type: "info", info })
      return { ok: true, info }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(IPC.session, () => container.session.snapshot())

  ipcMain.handle(IPC.proxyTest, async (_event, url: unknown) => {
    try {
      const status = await container.testProxy(typeof url === "string" ? url : undefined)
      return { ok: true, status }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
