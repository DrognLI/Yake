// 视图接口：每套界面只负责框架与外观，会话事件走同一套引擎。

import type { SessionListEntry } from "../../setting/Yake-API/app/app.ts"
import type { SessionSnapshot } from "../../setting/Yake-API/session/session.ts"
import type { EvidenceFile } from "../../setting/Yake-API/evidence/evidence.ts"
import type { AppEvent, AppInfo } from "./types.ts"
import type { IpcErr, IpcOk } from "../../setting/Yake-API/ipc/ipc.ts"
import type { SkillDetail } from "../../setting/Yake-API/skill/skill.ts"

export type ViewActions = {
  send: (text: string) => void
  stop: () => void
  reset: () => void
  setModel: (modelId: string) => void
  openSettings: () => void
  switchSession: (id: string) => void
  deleteSession: (id: string) => void
  reloadMcp: () => void
  reloadSkills: () => void
  readSkill: (id: string) => Promise<IpcOk<{ skill: SkillDetail }> | IpcErr>
  branch: (messageId: string) => void
  revert: (messageId: string) => void
}

export type ViewContext = {
  root: HTMLElement
  actions: ViewActions
}

export type UiView = {
  mount: (info: AppInfo) => void
  updateInfo: (info: AppInfo) => void
  session: (
    snapshot: SessionSnapshot,
    sessions: SessionListEntry[],
    draft?: string,
    evidence?: EvidenceFile,
  ) => void
  evidence: (file: EvidenceFile, sessionId?: string) => void
  event: (event: AppEvent) => void
  focus: () => void
}

export type ViewFactory = (context: ViewContext) => UiView
