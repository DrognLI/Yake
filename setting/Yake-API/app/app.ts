// 应用装配：配置、模型、会话、工具、Agent 循环。
// 会话可多开：新会话、切换、从消息分支、撤回消息都在这里。

import path from "node:path"
import {
  ConfigError,
  buildRuntimeConfig,
  loadSettings,
  resolveWorkspace,
  rootDir,
  saveSettings,
  settingDir,
  type RuntimeConfig,
  type Settings,
} from "../config/config.ts"
import { createProvider, type Provider } from "../provider/provider.ts"
import { configureProxy, normalizeProxy, type ProxyConfig } from "../http/http.ts"
import { checkProxy, type ProxyStatus } from "../proxy-check/proxy-check.ts"
import {
  Session,
  type SessionEvent,
  type SessionSnapshot,
  type UiMessage,
} from "../session/session.ts"
import { ToolRegistry } from "../tool-registry/tool-registry.ts"
import { AgentLoop } from "../agent/agent.ts"
import { buildSystemMessages } from "../prompt/prompt.ts"
import { listJailbreakDocs, loadJailbreak, type JailbreakDoc, type LoadedJailbreak } from "../jailbreak/jailbreak.ts"
import { writeFileTool } from "../write-file/write-file.ts"
import { webSearchTool } from "../web-search/web-search.ts"
import { createSessionStore } from "../session-store/session-store.ts"
import { createEvidenceStore, type EvidenceFile, type EvidenceStore } from "../evidence/evidence.ts"
import { captureSiteTool } from "../capture/capture.ts"
import { evidenceWriteTool } from "../evidence-write/evidence-write.ts"
import { startMcpServers, type McpServerStatus } from "../mcp/mcp.ts"
import { shellTool } from "../shell/shell.ts"
import { readFileTool } from "../read-file/read-file.ts"
import { editFileTool } from "../edit-file/edit-file.ts"
import { globFileTool } from "../glob-file/glob-file.ts"
import { grepFileTool } from "../grep-file/grep-file.ts"
import { jsEndpointsTool } from "../js-endpoints/js-endpoints.ts"
import { jsSecretsTool } from "../js-secrets/js-secrets.ts"
import { jsBeautifyTool } from "../js-beautify/js-beautify.ts"
import {
  findMentionedSkills,
  findSkill,
  listSkills,
  readSkill,
  type SkillDetail,
  type SkillInfo,
} from "../skill/skill.ts"
import { skillTool } from "../skill-tool/skill-tool.ts"

export type SessionListEntry = {
  id: string
  title: string
  status: "idle" | "running"
  updatedAt: number
}

export type SessionBroadcast = {
  type: "session"
  snapshot: SessionSnapshot
  sessions: SessionListEntry[]
  evidence: EvidenceFile
  draft?: string
}

export type EvidenceBroadcast = { type: "evidence"; sessionId: string; evidence: EvidenceFile }

export type ServerEvent = SessionEvent | SessionBroadcast | EvidenceBroadcast

export type AppInfo = {
  provider: { id: string; name: string; baseUrl: string }
  model: {
    id: string
    name: string
    contextWindow?: number
    maxOutputTokens?: number
    reasoningEffort?: string
    reasoningSupported?: boolean
    reasoningEfforts?: string[]
    reasoningDefault?: string
  }
  models: Array<{
    id: string
    name: string
    reasoningSupported?: boolean
    reasoningEfforts?: string[]
    reasoningDefault?: string
  }>
  keyConfigured: boolean
  keyEnv: string
  keySource: "settings" | "env" | "config" | "none"
  keyPreview: string
  proxy: ProxyConfig
  ui: { view: "blueprint" | "desk" }
  tools: string[]
  mcp: McpServerStatus[]
  skills: SkillInfo[]
  root: { enabled: boolean; configured: boolean }
  jailbreak: {
    enabled: boolean
    injected: boolean
    doc?: string
    available: Array<{ vendor: string; model: string; file: string }>
  }
  workspace: string
  configError?: string
  maxSteps: number
  maxRetries: number
}

export type SettingsPatch = Partial<Omit<Settings, "api_keys" | "proxy">> & {
  /** 写入当前 provider 的密钥；空字符串表示清除。 */
  apiKey?: string
  proxy?: Partial<ProxyConfig>
}

export type AppContainer = {
  info: () => AppInfo
  prompt: (text: string) => Promise<void>
  stop: () => void
  update: (patch: SettingsPatch) => Promise<AppInfo>
  testProxy: (url?: string) => Promise<ProxyStatus>
  sessionState: () => { session: SessionSnapshot; sessions: SessionListEntry[] }
  evidenceState: () => EvidenceFile
  reset: () => void
  switchSession: (id: string) => void
  deleteSession: (id: string) => void
  branchSession: (messageId: string) => void
  revertMessage: (messageId: string) => void
  flush: () => Promise<void>
  dispose: () => Promise<void>
  reloadMcp: () => Promise<McpServerStatus[]>
  readSkill: (id: string) => Promise<SkillDetail | null>
  reloadSkills: () => Promise<{ info: AppInfo; skills: SkillInfo[] }>
}

export type BootstrapResult = {
  info: AppInfo
  session: SessionSnapshot
  sessions: SessionListEntry[]
  evidence: EvidenceFile
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function bootstrap(publish: (event: ServerEvent) => void): Promise<AppContainer> {
  let settings = await loadSettings()
  const workspace = resolveWorkspace(settings)
  const store = createSessionStore(workspace)
  await store.init()
  // 证据与会话绑定：每个会话一个 store，写入 .Yake/evidence/<sessionId>.json。
  const evidenceStores = new Map<string, EvidenceStore>()
  const evidenceLoading = new Map<string, Promise<EvidenceFile>>()

  function ensureEvidence(sessionId: string): EvidenceStore {
    const existing = evidenceStores.get(sessionId)
    if (existing) return existing
    const store = createEvidenceStore(workspace, sessionId)
    evidenceStores.set(sessionId, store)
    store.subscribe((data) => publish({ type: "evidence", sessionId, evidence: data }))
    evidenceLoading.set(sessionId, store.load())
    return store
  }

  let skills = await listSkills(workspace).catch(() => [])
  let mcp = await startMcpServers({
    root: rootDir(),
    workspace,
    configPath: path.join(settingDir(), "Yake-Tool", "MCPS", "config.json"),
  })
  for (const entry of mcp.status) {
    console.log(`[mcp] ${entry.id}: ${entry.ok ? `${entry.tools} tools` : entry.error}`)
  }
  let runtime: RuntimeConfig | null = null
  let provider: Provider | null = null
  let configError: string | null = null
  let jailbreak: LoadedJailbreak | null = null
  let jailbreakDocs: JailbreakDoc[] = []

  const sessions: Session[] = []
  let active: Session | null = null

  const listSessions = (): SessionListEntry[] =>
    sessions.map((session) => ({
      id: session.id,
      title: session.title,
      status: session.status,
      updatedAt: session.updatedAt,
    }))

  const current = (): Session => {
    if (!active) throw new Error("没有活动会话")
    return active
  }

  function saveSession(session: Session): void {
    store.save({
      version: 1,
      id: session.id,
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      messages: session.messages,
      metrics: session.metrics,
    })
  }

  function makeSession(seed?: {
    id?: string
    createdAt?: number
    messages?: UiMessage[]
    title?: string
    metrics?: Session["metrics"]
  }): Session {
    let self: Session
    const session = new Session(
      (event) => {
        if (active === self) publish(event)
        saveSession(self)
      },
      { id: seed?.id, createdAt: seed?.createdAt },
    )
    self = session
    if (seed?.messages) session.restore(seed.messages, seed.title, seed.metrics)
    sessions.unshift(session)
    ensureEvidence(session.id)
    return session
  }

  const publishSession = (draft?: string): void => {
    const session = current()
    publish({
      type: "session",
      snapshot: session.snapshot(),
      sessions: listSessions(),
      evidence: ensureEvidence(session.id).snapshot(),
      draft,
    })
  }

  const halt = (): void => {
    if (agent.running) agent.stop()
    if (active?.status === "running") active.setStatus("idle")
  }

  async function refresh(): Promise<void> {
    configureProxy(settings.proxy)
    try {
      runtime = await buildRuntimeConfig(settings)
      provider = createProvider(runtime)
      configError = null
    } catch (error) {
      runtime = null
      provider = null
      configError = describeError(error)
    }

    jailbreakDocs = await listJailbreakDocs().catch(() => [])
    jailbreak = runtime
      ? await loadJailbreak(runtime.model.id, settings.jailbreak === true).catch(() => null)
      : null
  }

  await refresh()

  const registry = new ToolRegistry()
    .register(writeFileTool)
    .register(readFileTool)
    .register(editFileTool)
    .register(globFileTool)
    .register(grepFileTool)
    .register(jsEndpointsTool)
    .register(jsSecretsTool)
    .register(jsBeautifyTool)
    .register(shellTool)
    .register(webSearchTool)
    .register(captureSiteTool)
    .register(evidenceWriteTool)
    .register(skillTool)

  const attachMcp = () => {
    for (const tool of mcp.tools) registry.register(tool)
  }
  attachMcp()

  const stored = await store.load()
  for (const data of stored) {
    const session = makeSession({
      id: data.id,
      createdAt: data.createdAt,
      messages: data.messages,
      title: data.title,
      metrics: data.metrics,
    })
    session.updatedAt = data.updatedAt
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt)
  active = sessions[0] ?? makeSession()
  await Promise.all([...evidenceLoading.values()])

  const agent = new AgentLoop({
    getSession: current,
    getEvidence: (sessionId) => ensureEvidence(sessionId),
    registry,
    getRuntime: () => {
      if (!runtime) throw new ConfigError(configError ?? "模型配置不可用")
      return runtime
    },
    getProvider: () => {
      if (!provider) throw new ConfigError(configError ?? "模型配置不可用")
      return provider
    },
    getSystemMessages: async (config, userText) => {
      const mentioned = findMentionedSkills(userText, skills)
      const skillDetails = await Promise.all(mentioned.map((skill) => readSkill(skill).catch(() => null)))
      return buildSystemMessages({
        workspace: config.workspace,
        model: config.model.id,
        tools: registry.names(),
        jailbreak: jailbreak?.text ?? null,
        rootPassword: settings.root_inject === true ? (settings.root_password?.trim() || null) : null,
        skills,
        skillDetails: skillDetails.filter((detail): detail is SkillDetail => Boolean(detail)),
      })
    },
    getMaxSteps: () => settings.max_steps ?? 16,
  })

  function info(): AppInfo {
    const model = runtime?.model
    return {
      provider: {
        id: runtime?.provider.id ?? settings.provider ?? "-",
        name: runtime?.provider.display_name ?? "-",
        baseUrl: runtime?.provider.base_url ?? "",
      },
      model: {
        id: model?.id ?? settings.model ?? "-",
        name: model?.display_name ?? model?.id ?? "-",
        contextWindow: model?.context_window,
        maxOutputTokens: model?.max_output_tokens,
        reasoningEffort: runtime?.reasoningEffort,
        reasoningSupported: model?.reasoning?.supported === true,
        reasoningEfforts: model?.reasoning?.efforts ?? [],
        reasoningDefault: model?.reasoning?.default ?? undefined,
      },
      models: (runtime?.models ?? []).map((entry) => ({
        id: entry.id,
        name: entry.display_name ?? entry.id,
        reasoningSupported: entry.reasoning?.supported === true,
        reasoningEfforts: entry.reasoning?.efforts ?? [],
        reasoningDefault: entry.reasoning?.default ?? undefined,
      })),
      keyConfigured: Boolean(runtime?.apiKey),
      keyEnv: runtime?.apiKeyEnv ?? "",
      keySource: runtime?.apiKeySource ?? "none",
      keyPreview: runtime?.apiKey ? runtime.apiKey.slice(-4) : "",
      proxy: runtime?.proxy ?? normalizeProxy(settings.proxy),
      ui: { view: settings.ui_view === "blueprint" ? "blueprint" : "desk" },
      tools: registry.names(),
      mcp: mcp.status,
      skills,
      root: {
        enabled: settings.root_inject === true,
        configured: Boolean(settings.root_password?.trim()),
      },
      jailbreak: {
        enabled: settings.jailbreak === true,
        injected: Boolean(jailbreak),
        doc: jailbreak ? `${jailbreak.doc.vendor}/${jailbreak.doc.file}` : undefined,
        available: jailbreakDocs.map((doc) => ({ vendor: doc.vendor, model: doc.model, file: doc.file })),
      },
      workspace: runtime?.workspace ?? "",
      configError: configError ?? undefined,
      maxSteps: settings.max_steps ?? 16,
      maxRetries: runtime?.maxRetries ?? settings.max_retries ?? 1,
    }
  }

  return {
    info,
    prompt: (text) => agent.run(text),
    stop: () => agent.stop(),

    sessionState: () => ({ session: current().snapshot(), sessions: listSessions() }),

    evidenceState: () => ensureEvidence(current().id).snapshot(),

    reset: () => {
      halt()
      active = makeSession()
      publishSession()
    },

    switchSession: (id) => {
      const target = sessions.find((session) => session.id === id)
      if (!target || target === active) return
      halt()
      active = target
      publishSession()
    },

    deleteSession: (id) => {
      const index = sessions.findIndex((session) => session.id === id)
      if (index < 0) return
      const target = sessions[index]
      if (active === target) halt()
      sessions.splice(index, 1)
      store.remove(id)
      const evidenceStore = evidenceStores.get(id)
      if (evidenceStore) {
        evidenceStores.delete(id)
        void evidenceStore.remove()
      }

      if (!sessions.length) {
        active = makeSession()
      } else if (active === target) {
        sessions.sort((a, b) => b.updatedAt - a.updatedAt)
        active = sessions[0]
      }
      publishSession()
    },

    branchSession: (messageId) => {
      const source = current()
      const prefix = source.through(messageId)
      if (!prefix) {
        publish({ type: "error", message: "找不到要分支的消息" })
        return
      }
      halt()
      const sourceEvidence = ensureEvidence(source.id).snapshot()
      active = makeSession({ messages: prefix, title: `${source.title} · 分支` })
      saveSession(active)
      void ensureEvidence(active.id).replace(sourceEvidence)
      publishSession()
    },

    revertMessage: (messageId) => {
      halt()
      const draft = current().revertTo(messageId)
      saveSession(current())
      publishSession(draft ?? undefined)
    },

    update: async (patch) => {
      const { apiKey, proxy, ...rest } = patch
      let next: Settings = { ...settings, ...rest }

      if (apiKey !== undefined) {
        const providerId = next.provider ?? runtime?.provider.id ?? settings.provider ?? ""
        const keys = { ...(settings.api_keys ?? {}) }
        if (apiKey.trim()) keys[providerId] = apiKey.trim()
        else delete keys[providerId]
        next = { ...next, api_keys: keys }
      }

      if (proxy) {
        const url = (proxy.url ?? settings.proxy?.url ?? "").trim()
        const enabled = proxy.enabled ?? settings.proxy?.enabled ?? false
        next = { ...next, proxy: { enabled: Boolean(enabled && url), url } }
      }

      settings = await saveSettings(next)
      await refresh()
      return info()
    },

    testProxy: async (url) => {
      const target = (url ?? "").trim() || runtime?.proxy.url || settings.proxy?.url || ""
      return checkProxy({ enabled: Boolean(target), url: target })
    },

    flush: () => store.flush(),

    dispose: () => mcp.stop(),

    reloadMcp: async () => {
      await mcp.stop()
      mcp = await startMcpServers({
        root: rootDir(),
        workspace,
        configPath: path.join(settingDir(), "Yake-Tool", "MCPS", "config.json"),
      })
      attachMcp()
      for (const entry of mcp.status) {
        console.log(`[mcp] ${entry.id}: ${entry.ok ? `${entry.tools} tools` : entry.error}`)
      }
      return mcp.status
    },

    readSkill: async (id) => {
      const skill = findSkill(skills, id)
      if (!skill) return null
      return readSkill(skill)
    },

    reloadSkills: async () => {
      skills = await listSkills(workspace).catch(() => [])
      console.log(`[skill] ${skills.length} skills`)
      return { info: info(), skills }
    },
  }
}
