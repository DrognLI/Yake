// 应用装配：把配置、模型、会话、工具、Agent 循环组装成一个可用的容器。
// 这里只做装配与生命周期，不实现具体功能。

import {
  ConfigError,
  buildRuntimeConfig,
  loadSettings,
  saveSettings,
  type RuntimeConfig,
  type Settings,
} from "../config/config.ts"
import { createProvider, type Provider } from "../provider/provider.ts"
import { configureProxy, normalizeProxy, type ProxyConfig } from "../http/http.ts"
import { checkProxy, type ProxyStatus } from "../proxy-check/proxy-check.ts"
import { Session, type SessionEvent, type SessionSnapshot } from "../session/session.ts"
import { ToolRegistry } from "../tool-registry/tool-registry.ts"
import { AgentLoop } from "../agent/agent.ts"
import { buildSystemMessages } from "../prompt/prompt.ts"
import { listJailbreakDocs, loadJailbreak, type JailbreakDoc, type LoadedJailbreak } from "../jailbreak/jailbreak.ts"
import { writeFileTool } from "../write-file/write-file.ts"
import { webSearchTool } from "../web-search/web-search.ts"

export type AppInfo = {
  provider: { id: string; name: string; baseUrl: string }
  model: {
    id: string
    name: string
    contextWindow?: number
    maxOutputTokens?: number
    reasoningEffort?: string
  }
  models: Array<{ id: string; name: string }>
  keyConfigured: boolean
  keyEnv: string
  keySource: "settings" | "env" | "config" | "none"
  keyPreview: string
  proxy: ProxyConfig
  ui: { view: "blueprint" | "case" | "desk" }
  tools: string[]
  jailbreak: {
    enabled: boolean
    injected: boolean
    doc?: string
    available: Array<{ vendor: string; model: string; file: string }>
  }
  workspace: string
  configError?: string
  maxSteps: number
}

export type SettingsPatch = Partial<Omit<Settings, "api_keys" | "proxy">> & {
  /** 写入当前 provider 的密钥；空字符串表示清除。 */
  apiKey?: string
  proxy?: Partial<ProxyConfig>
}

export type AppContainer = {
  session: Session
  info: () => AppInfo
  prompt: (text: string) => Promise<void>
  stop: () => void
  reset: () => void
  update: (patch: SettingsPatch) => Promise<AppInfo>
  testProxy: (url?: string) => Promise<ProxyStatus>
}

export type BootstrapResult = {
  info: AppInfo
  session: SessionSnapshot
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function bootstrap(publish: (event: SessionEvent) => void): Promise<AppContainer> {
  let settings = await loadSettings()
  let runtime: RuntimeConfig | null = null
  let provider: Provider | null = null
  let configError: string | null = null
  let jailbreak: LoadedJailbreak | null = null
  let jailbreakDocs: JailbreakDoc[] = []

  const session = new Session(publish)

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

  const registry = new ToolRegistry().register(writeFileTool).register(webSearchTool)

  const agent = new AgentLoop({
    session,
    registry,
    getRuntime: () => {
      if (!runtime) throw new ConfigError(configError ?? "模型配置不可用")
      return runtime
    },
    getProvider: () => {
      if (!provider) throw new ConfigError(configError ?? "模型配置不可用")
      return provider
    },
    getSystemMessages: (config) =>
      buildSystemMessages({
        workspace: config.workspace,
        model: config.model.id,
        tools: registry.names(),
        jailbreak: jailbreak?.text ?? null,
      }),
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
      },
      models: (runtime?.models ?? []).map((entry) => ({ id: entry.id, name: entry.display_name ?? entry.id })),
      keyConfigured: Boolean(runtime?.apiKey),
      keyEnv: runtime?.apiKeyEnv ?? "",
      keySource: runtime?.apiKeySource ?? "none",
      keyPreview: runtime?.apiKey ? runtime.apiKey.slice(-4) : "",
      proxy: runtime?.proxy ?? normalizeProxy(settings.proxy),
      ui: { view: settings.ui_view ?? "case" },
      tools: registry.names(),
      jailbreak: {
        enabled: settings.jailbreak === true,
        injected: Boolean(jailbreak),
        doc: jailbreak ? `${jailbreak.doc.vendor}/${jailbreak.doc.file}` : undefined,
        available: jailbreakDocs.map((doc) => ({ vendor: doc.vendor, model: doc.model, file: doc.file })),
      },
      workspace: runtime?.workspace ?? "",
      configError: configError ?? undefined,
      maxSteps: settings.max_steps ?? 16,
    }
  }

  return {
    session,
    info,
    prompt: (text) => agent.run(text),
    stop: () => agent.stop(),
    reset: () => {
      if (agent.running) agent.stop()
      session.reset()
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
  }
}
