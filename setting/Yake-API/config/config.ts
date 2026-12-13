// 配置层：负责定位项目路径、读写用户设置、加载厂商默认模型配置。
// 约束：本文件只做配置的读取与解析，不发起任何网络请求。

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { ProxyConfig } from "../http/http.ts"

const CONFIG_DIR = path.dirname(fileURLToPath(import.meta.url))

// 打包后 import.meta.url 指向 bundle，因此入口会先写入 YAKE_ROOT。
// 延迟求值，避免模块初始化顺序早于 YAKE_ROOT 的注入。
export function rootDir(): string {
  return process.env.YAKE_ROOT ? path.resolve(process.env.YAKE_ROOT) : path.resolve(CONFIG_DIR, "../../..")
}

export function settingDir(): string {
  return path.join(rootDir(), "setting")
}

export function providerDir(): string {
  return path.join(settingDir(), "models", "dafault-config")
}

export function jailbreakDir(): string {
  return path.join(settingDir(), "models", "jailbreak")
}

export function settingsFile(): string {
  return path.join(settingDir(), "settings.json")
}

/** 工作区优先级：启动参数/环境变量 > 设置文件 > 项目根。 */
export function resolveWorkspace(settings: Settings): string {
  const fromEnv = (process.env.YAKE_WORKSPACE ?? "").trim()
  if (fromEnv) return path.resolve(fromEnv)
  if (settings.workspace?.trim()) return path.resolve(rootDir(), settings.workspace)
  return rootDir()
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConfigError"
  }
}

export type Reasoning = {
  supported?: boolean
  efforts?: string[]
  default?: string
}

export type ModelEntry = {
  id: string
  display_name?: string
  api?: string
  context_window?: number
  max_output_tokens?: number
  reasoning?: Reasoning
}

export type ProviderInfo = {
  id: string
  display_name?: string
  base_url: string
  api_key?: string
  api_key_env?: string
  auth?: string
  stream?: boolean
  timeout_ms?: number
  headers?: Record<string, string>
  session_header?: string
}

export type ProviderFile = {
  version?: number
  provider: ProviderInfo
  defaults?: {
    model?: string
    reasoning_effort?: string
    max_output_tokens?: number
    temperature?: number
  }
  models?: Record<string, Omit<ModelEntry, "id">>
  notes?: unknown
}

export type Settings = {
  provider?: string
  model?: string
  reasoning_effort?: string
  jailbreak?: boolean
  max_steps?: number
  /** 模型请求失败后的重试次数（0-5），默认 1。 */
  max_retries?: number
  workspace?: string
  /** 界面视图：blueprint 图纸 / case 档案 / desk 控制台。 */
  ui_view?: "blueprint" | "desk"
  /** 是否把 root 密码注入提示词。 */
  root_inject?: boolean
  /** 本机 root 密码，明文存于 setting/settings.json（该文件不入库）。 */
  root_password?: string
  /** 按 provider.id 存密钥；写入 setting/settings.json，优先级高于环境变量。 */
  api_keys?: Record<string, string>
  /** 本地代理；所有出站请求（模型与联网工具）都经过它。 */
  proxy?: ProxyConfig
}

export type RuntimeConfig = {
  provider: ProviderInfo
  models: ModelEntry[]
  model: ModelEntry
  apiKey: string
  apiKeyEnv: string
  apiKeySource: "settings" | "env" | "config" | "none"
  headers: Record<string, string>
  timeoutMs: number
  temperature?: number
  reasoningEffort?: string
  maxOutputTokens?: number
  maxRetries: number
  workspace: string
  proxy: ProxyConfig
  sourceFile: string
}

const DEFAULT_SETTINGS: Settings = {
  jailbreak: false,
  max_steps: 16,
  workspace: "",
}

async function readSettingsFile(): Promise<Settings> {
  try {
    const raw = await readFile(settingsFile(), "utf8")
    const parsed = JSON.parse(raw) as Settings
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_SETTINGS }
    throw new ConfigError(`读取 setting/settings.json 失败：${(error as Error).message}`)
  }
}

export async function loadSettings(): Promise<Settings> {
  const settings = await readSettingsFile()
  try {
    await readFile(settingsFile(), "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    await writeSettings(settings)
  }
  return settings
}

export async function writeSettings(next: Settings): Promise<Settings> {
  await mkdir(settingDir(), { recursive: true })
  await writeFile(settingsFile(), `${JSON.stringify(next, null, 2)}\n`, "utf8")
  return next
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await readSettingsFile()
  return writeSettings({ ...DEFAULT_SETTINGS, ...current, ...patch })
}

export async function listProviderFiles(): Promise<string[]> {
  try {
    const files = await readdir(providerDir())
    return files.filter((file) => file.endsWith(".json")).sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw error
  }
}

export async function readProviderFile(fileName: string): Promise<ProviderFile> {
  const fullPath = path.join(providerDir(), fileName)
  const parsed = JSON.parse(await readFile(fullPath, "utf8")) as ProviderFile
  if (!parsed.provider?.id || !parsed.provider?.base_url) {
    throw new ConfigError(`${fileName} 缺少 provider.id 或 provider.base_url`)
  }
  return parsed
}

function pickMaxOutputTokens(model: ModelEntry, defaults: ProviderFile["defaults"]): number | undefined {
  const limits = [defaults?.max_output_tokens ?? 0, model.max_output_tokens ?? 0].filter((value) => value > 0)
  if (!limits.length) return undefined
  return Math.min(...limits)
}

function pickReasoningEffort(model: ModelEntry, defaults: ProviderFile["defaults"], settings: Settings): string | undefined {
  if (!model.reasoning?.supported) return undefined
  const wanted = settings.reasoning_effort?.trim() || defaults?.reasoning_effort?.trim() || ""
  if (!wanted) return undefined
  const efforts = model.reasoning.efforts ?? []
  if (!efforts.length || efforts.includes(wanted)) return wanted
  return model.reasoning.default
}

export async function buildRuntimeConfig(settings: Settings): Promise<RuntimeConfig> {
  const files = await listProviderFiles()
  if (!files.length) throw new ConfigError("setting/models/dafault-config 下没有可用的模型配置文件")

  let sourceFile = files[0]
  let providerFile: ProviderFile | undefined
  for (const file of files) {
    const candidate = await readProviderFile(file)
    if (!settings.provider || candidate.provider.id === settings.provider) {
      sourceFile = file
      providerFile = candidate
      break
    }
  }
  if (!providerFile) throw new ConfigError(`找不到 provider：${settings.provider ?? "(未指定)"}`)

  const models: ModelEntry[] = Object.entries(providerFile.models ?? {}).map(([id, model]) => ({ id, ...model }))
  if (!models.length) throw new ConfigError(`${sourceFile} 中没有 models 定义`)

  const wantedModel = settings.model ?? providerFile.defaults?.model
  const model = models.find((entry) => entry.id === wantedModel) ?? models[0]

  const apiKeyEnv = providerFile.provider.api_key_env ?? ""
  const storedKey = settings.api_keys?.[providerFile.provider.id]?.trim() ?? ""
  const envKey = apiKeyEnv ? (process.env[apiKeyEnv] ?? "").trim() : ""
  const staticKey = (providerFile.provider.api_key ?? "").trim()
  const apiKey = storedKey || envKey || staticKey
  const apiKeySource = storedKey ? "settings" : envKey ? "env" : staticKey ? "config" : "none"

  const workspace = resolveWorkspace(settings)
  const proxyUrl = (settings.proxy?.url ?? "").trim()
  const proxy: ProxyConfig = { enabled: Boolean(settings.proxy?.enabled && proxyUrl), url: proxyUrl }

  return {
    provider: providerFile.provider,
    models,
    model,
    apiKey,
    apiKeyEnv,
    apiKeySource,
    headers: providerFile.provider.headers ?? {},
    timeoutMs: providerFile.provider.timeout_ms ?? 300_000,
    temperature: providerFile.defaults?.temperature,
    reasoningEffort: pickReasoningEffort(model, providerFile.defaults, settings),
    maxOutputTokens: pickMaxOutputTokens(model, providerFile.defaults),
    maxRetries: Math.min(5, Math.max(0, Math.floor(settings.max_retries ?? 1))),
    workspace,
    proxy,
    sourceFile,
  }
}
