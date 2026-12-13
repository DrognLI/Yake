// 渲染进程使用的类型与全局桥声明。只引用类型，不引入主进程运行时代码。

import type { AppInfo, BootstrapResult, SessionListEntry } from "../../setting/Yake-API/app/app.ts"
import type { AppEvent, IpcErr, IpcOk } from "../../setting/Yake-API/ipc/ipc.ts"
import type { SessionSnapshot, UiMessage } from "../../setting/Yake-API/session/session.ts"
import type { ProxyStatus } from "../../setting/Yake-API/proxy-check/proxy-check.ts"
import type { EvidenceFile } from "../../setting/Yake-API/evidence/evidence.ts"
import type { SkillDetail } from "../../setting/Yake-API/skill/skill.ts"

export type YakeBridge = {
  bootstrap: () => Promise<BootstrapResult>
  prompt: (text: string) => Promise<IpcOk | IpcErr>
  stop: () => Promise<IpcOk>
  reset: () => Promise<IpcOk>
  session: () => Promise<{ session: SessionSnapshot; sessions: SessionListEntry[] }>
  evidence: () => Promise<EvidenceFile>
  switchSession: (id: string) => Promise<IpcOk | IpcErr>
  deleteSession: (id: string) => Promise<IpcOk | IpcErr>
  branchSession: (messageId: string) => Promise<IpcOk | IpcErr>
  revertMessage: (messageId: string) => Promise<IpcOk | IpcErr>
  update: (patch: {
    model?: string
    provider?: string
    jailbreak?: boolean
    max_steps?: number
    max_retries?: number
    reasoning_effort?: string
    apiKey?: string
    ui_view?: "blueprint" | "desk"
    proxy?: { enabled?: boolean; url?: string }
  }) => Promise<IpcOk<{ info: AppInfo }> | IpcErr>
  testProxy: (url?: string) => Promise<{ ok: true; status: ProxyStatus } | IpcErr>
  reloadMcp: () => Promise<IpcOk<{ info: AppInfo }> | IpcErr>
  readSkill: (id: string) => Promise<IpcOk<{ skill: SkillDetail }> | IpcErr>
  reloadSkills: () => Promise<IpcOk<{ info: AppInfo }> | IpcErr>
  onEvent: (handler: (event: AppEvent) => void) => () => void
}

declare global {
  interface Window {
    yake: YakeBridge
  }
}

export type { AppEvent, AppInfo, EvidenceFile, SessionListEntry, UiMessage }
