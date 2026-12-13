// preload 桥：把主进程能力以最小面暴露给渲染进程。
// 不暴露 Node 能力，只暴露命名好的调用。

import { contextBridge, ipcRenderer } from "electron"

const api = {
  bootstrap: () => ipcRenderer.invoke("yake:bootstrap"),
  prompt: (text: string) => ipcRenderer.invoke("yake:prompt", text),
  stop: () => ipcRenderer.invoke("yake:stop"),
  reset: () => ipcRenderer.invoke("yake:reset"),
  session: () => ipcRenderer.invoke("yake:session"),
  evidence: () => ipcRenderer.invoke("yake:evidence"),
  switchSession: (id: string) => ipcRenderer.invoke("yake:session-switch", id),
  deleteSession: (id: string) => ipcRenderer.invoke("yake:session-delete", id),
  branchSession: (messageId: string) => ipcRenderer.invoke("yake:session-branch", messageId),
  revertMessage: (messageId: string) => ipcRenderer.invoke("yake:session-revert", messageId),
  update: (patch: Record<string, unknown>) => ipcRenderer.invoke("yake:update", patch),
  testProxy: (url?: string) => ipcRenderer.invoke("yake:proxy-test", url),
  reloadMcp: () => ipcRenderer.invoke("yake:mcp-reload"),
  readSkill: (id: string) => ipcRenderer.invoke("yake:skill-read", id),
  reloadSkills: () => ipcRenderer.invoke("yake:skill-reload"),
  onEvent: (handler: (event: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload)
    ipcRenderer.on("yake:event", listener)
    return () => ipcRenderer.removeListener("yake:event", listener)
  },
}

contextBridge.exposeInMainWorld("yake", api)
