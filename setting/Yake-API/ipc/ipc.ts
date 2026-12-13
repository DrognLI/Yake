// 主进程与渲染进程之间的 IPC 通道。
// 通道只做参数校验与转发，业务逻辑留在各自的功能模块里。

import { ipcMain } from "electron"
import type { AppContainer, AppInfo, ServerEvent, SettingsPatch } from "../app/app.ts"

export type AppEvent = ServerEvent | { type: "info"; info: AppInfo }

export const IPC = {
  bootstrap: "yake:bootstrap",
  prompt: "yake:prompt",
  stop: "yake:stop",
  reset: "yake:reset",
  update: "yake:update",
  proxyTest: "yake:proxy-test",
  mcpReload: "yake:mcp-reload",
  skillRead: "yake:skill-read",
  skillReload: "yake:skill-reload",
  session: "yake:session",
  evidence: "yake:evidence",
  sessionSwitch: "yake:session-switch",
  sessionDelete: "yake:session-delete",
  sessionBranch: "yake:session-branch",
  sessionRevert: "yake:session-revert",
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
  if (typeof patch.max_retries === "number" && Number.isFinite(patch.max_retries) && patch.max_retries >= 0) {
    next.max_retries = Math.min(5, Math.floor(patch.max_retries))
  }
  if (typeof patch.reasoning_effort === "string") {
    next.reasoning_effort = patch.reasoning_effort.trim()
  }
  if (patch.ui_view === "blueprint" || patch.ui_view === "desk") {
    next.ui_view = patch.ui_view
  }
  if (typeof patch.root_inject === "boolean") next.root_inject = patch.root_inject
  if (typeof patch.root_password === "string") next.root_password = patch.root_password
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
  ipcMain.handle(IPC.bootstrap, () => ({
    info: container.info(),
    ...container.sessionState(),
    evidence: container.evidenceState(),
  }))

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

  ipcMain.handle(IPC.mcpReload, async (): Promise<IpcOk<{ info: AppInfo }> | IpcErr> => {
    try {
      await container.reloadMcp()
      const info = container.info()
      publish({ type: "info", info })
      return { ok: true, info }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(IPC.skillRead, async (_event, id: unknown) => {
    if (typeof id !== "string" || !id.trim()) return { ok: false, error: "skill id 无效" }
    try {
      const skill = await container.readSkill(id.trim())
      if (!skill) return { ok: false, error: `未找到 skill：${id}` }
      return { ok: true, skill }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(IPC.skillReload, async (): Promise<IpcOk<{ info: AppInfo }> | IpcErr> => {
    try {
      const result = await container.reloadSkills()
      publish({ type: "info", info: result.info })
      return { ok: true, info: result.info }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(IPC.session, () => container.sessionState())
  ipcMain.handle(IPC.evidence, () => container.evidenceState())

  ipcMain.handle(IPC.sessionSwitch, (_event, id: unknown): IpcOk | IpcErr => {
    if (typeof id !== "string" || !id) return { ok: false, error: "会话 ID 无效" }
    container.switchSession(id)
    return { ok: true }
  })

  ipcMain.handle(IPC.sessionDelete, (_event, id: unknown): IpcOk | IpcErr => {
    if (typeof id !== "string" || !id) return { ok: false, error: "会话 ID 无效" }
    container.deleteSession(id)
    return { ok: true }
  })

  ipcMain.handle(IPC.sessionBranch, (_event, messageId: unknown): IpcOk | IpcErr => {
    if (typeof messageId !== "string" || !messageId) return { ok: false, error: "消息 ID 无效" }
    container.branchSession(messageId)
    return { ok: true }
  })

  ipcMain.handle(IPC.sessionRevert, (_event, messageId: unknown): IpcOk | IpcErr => {
    if (typeof messageId !== "string" || !messageId) return { ok: false, error: "消息 ID 无效" }
    container.revertMessage(messageId)
    return { ok: true }
  })

  ipcMain.handle(IPC.proxyTest, async (_event, url: unknown) => {
    try {
      const status = await container.testProxy(typeof url === "string" ? url : undefined)
      return { ok: true, status }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
