// MCP 客户端：读取 setting/Yake-Tool/MCPS/config.json，启动 stdio 服务，把工具注册成 Yake 工具。
// 配置形式移植自 opencode：mcp.<name> = { type: "local" | "remote", command: string[], environment, timeout }。

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { access, readFile } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"

export type McpTimeoutConfig = {
  /** 建立连接与 initialize 的超时 */
  startup?: number
  /** tools/list 等发现请求的超时 */
  catalog?: number
  /** tools/call 的超时 */
  execution?: number
}

export type McpLocalConfig = {
  type: "local"
  command: string[]
  cwd?: string
  environment?: Record<string, string>
  disabled?: boolean
  timeout?: McpTimeoutConfig
}

export type McpRemoteConfig = {
  type: "remote"
  url: string
  headers?: Record<string, string>
  disabled?: boolean
  timeout?: McpTimeoutConfig
}

export type McpServerEntry = McpLocalConfig | McpRemoteConfig

/** 旧版数组格式，保留兼容 */
export type LegacyServerConfig = {
  id: string
  enabled?: boolean
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  timeoutMs?: number
  initTimeoutMs?: number
}

export type McpConfig = {
  version?: number
  timeout?: McpTimeoutConfig
  mcp?: Record<string, McpServerEntry>
  servers?: LegacyServerConfig[]
}

export type McpToolInfo = {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export type McpServerStatus = {
  id: string
  ok: boolean
  tools: number
  error?: string
  pid?: number
}

export type McpManager = {
  tools: ToolDefinition[]
  status: McpServerStatus[]
  stop: () => Promise<void>
}

type JsonRpcMessage = {
  jsonrpc?: string
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code?: number; message?: string; data?: unknown }
}

type ResolvedServer = {
  id: string
  command: string
  args: string[]
  cwd: string
  env: Record<string, string>
  initTimeoutMs: number
  catalogTimeoutMs: number
  timeoutMs: number
  remote?: string
}

const DEFAULT_STARTUP = 30_000
const DEFAULT_CATALOG = 30_000
const DEFAULT_EXECUTION = 180_000

function sanitizeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 48)
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

class StdioClient {
  private readonly server: ResolvedServer
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ""
  private nextId = 1
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  private stderr = ""

  constructor(server: ResolvedServer) {
    this.server = server
  }

  get pid(): number | undefined {
    return this.child?.pid
  }

  async connect(): Promise<void> {
    const child = spawn(this.server.command, this.server.args, {
      cwd: this.server.cwd,
      env: { ...process.env, ...this.server.env },
      stdio: ["pipe", "pipe", "pipe"],
    })
    this.child = child

    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => this.onData(chunk))
    child.stderr.setEncoding("utf8")
    child.stderr.on("data", (chunk: string) => {
      this.stderr = `${this.stderr}${chunk}`.slice(-6000)
    })
    child.on("error", (error) => this.failAll(error))
    child.on("exit", (code, signal) => {
      const suffix = this.stderr.trim() ? `\n${this.stderr.trim().slice(-2000)}` : ""
      this.failAll(new Error(`MCP ${this.server.id} exited (${code ?? signal ?? "unknown"})${suffix}`))
    })

    await this.request(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "yake", version: "0.1.0" },
      },
      this.server.initTimeoutMs,
    )
    this.notify("notifications/initialized")
  }

  async listTools(): Promise<McpToolInfo[]> {
    const tools: McpToolInfo[] = []
    let cursor: string | undefined
    for (let page = 0; page < 20; page++) {
      const result = (await this.request("tools/list", cursor ? { cursor } : {}, this.server.catalogTimeoutMs)) as {
        tools?: McpToolInfo[]
        nextCursor?: string
      }
      tools.push(...(result?.tools ?? []))
      cursor = result?.nextCursor
      if (!cursor) break
    }
    return tools
  }

  async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.request("tools/call", { name, arguments: args }, this.server.timeoutMs)
  }

  close(): Promise<void> {
    const child = this.child
    this.child = null
    if (!child || child.killed) return Promise.resolve()
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL")
        } catch {
          // ignore
        }
        resolve()
      }, 1500)
      child.once("exit", () => {
        clearTimeout(timer)
        resolve()
      })
      try {
        child.kill("SIGTERM")
      } catch {
        clearTimeout(timer)
        resolve()
      }
    })
  }

  private notify(method: string, params?: unknown): void {
    this.write({ jsonrpc: "2.0", method, params })
  }

  private request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`MCP ${this.server.id} ${method} 超时（${timeoutMs}ms）`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.write({ jsonrpc: "2.0", id, method, params })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private write(message: JsonRpcMessage): void {
    if (!this.child?.stdin.writable) throw new Error(`MCP ${this.server.id} stdin 不可写`)
    this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let index = this.buffer.indexOf("\n")
    while (index >= 0) {
      const line = this.buffer.slice(0, index).trim()
      this.buffer = this.buffer.slice(index + 1)
      if (line) this.onLine(line)
      index = this.buffer.indexOf("\n")
    }
  }

  private onLine(line: string): void {
    let message: JsonRpcMessage
    try {
      message = JSON.parse(line) as JsonRpcMessage
    } catch {
      return
    }

    if (message.id !== undefined && message.method) {
      if (message.method === "ping") this.write({ jsonrpc: "2.0", id: message.id, result: {} })
      else
        this.write({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: -32601, message: `Unsupported method: ${message.method}` },
        })
      return
    }

    if (message.id === undefined) return
    const entry = this.pending.get(Number(message.id))
    if (!entry) return
    this.pending.delete(Number(message.id))
    clearTimeout(entry.timer)
    if (message.error) entry.reject(new Error(message.error.message ?? "MCP 请求失败"))
    else entry.resolve(message.result)
  }

  private failAll(error: Error): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(error)
    }
    this.pending.clear()
  }
}

function resultText(result: unknown): string {
  if (!result || typeof result !== "object") return JSON.stringify(result)
  const record = result as { content?: Array<Record<string, unknown>>; isError?: boolean }
  if (!Array.isArray(record.content)) return JSON.stringify(result)
  return record.content
    .map((item) => (item.type === "text" && typeof item.text === "string" ? item.text : JSON.stringify(item)))
    .join("\n")
}

function resolveCwd(value: string | undefined, base: string): string {
  if (!value) return base
  return path.isAbsolute(value) ? value : path.resolve(base, value)
}

function resolveConfig(config: McpConfig, options: { root: string; workspace: string }): ResolvedServer[] {
  const servers: ResolvedServer[] = []
  const defaults = config.timeout ?? {}

  for (const [id, entry] of Object.entries(config.mcp ?? {})) {
    if (entry.disabled === true) continue
    if (entry.type === "remote") {
      servers.push({
        id,
        command: "",
        args: [],
        cwd: options.workspace,
        env: {},
        initTimeoutMs: 0,
        catalogTimeoutMs: 0,
        timeoutMs: 0,
        remote: entry.url,
      })
      continue
    }
    const [command, ...args] = entry.command
    if (!command) continue
    servers.push({
      id,
      command,
      args,
      // opencode 的 cwd 相对 workspace；这里保持同样语义，缺省用 workspace。
      cwd: resolveCwd(entry.cwd, options.workspace),
      env: entry.environment ?? {},
      initTimeoutMs: entry.timeout?.startup ?? defaults.startup ?? DEFAULT_STARTUP,
      catalogTimeoutMs: entry.timeout?.catalog ?? defaults.catalog ?? DEFAULT_CATALOG,
      timeoutMs: entry.timeout?.execution ?? defaults.execution ?? DEFAULT_EXECUTION,
    })
  }

  for (const server of config.servers ?? []) {
    if (server.enabled === false) continue
    servers.push({
      id: server.id,
      command: server.command,
      args: server.args ?? [],
      cwd: resolveCwd(server.cwd, options.root),
      env: server.env ?? {},
      initTimeoutMs: server.initTimeoutMs ?? DEFAULT_STARTUP,
      catalogTimeoutMs: server.initTimeoutMs ?? DEFAULT_CATALOG,
      timeoutMs: server.timeoutMs ?? DEFAULT_EXECUTION,
    })
  }
  return servers
}

export async function startMcpServers(options: {
  root: string
  workspace: string
  configPath: string
}): Promise<McpManager> {
  let config: McpConfig = {}
  try {
    config = JSON.parse(await readFile(options.configPath, "utf8")) as McpConfig
  } catch {
    return { tools: [], status: [], stop: async () => undefined }
  }

  const clients: Array<{ id: string; client: StdioClient }> = []
  const tools: ToolDefinition[] = []
  const status: McpServerStatus[] = []

  for (const server of resolveConfig(config, options)) {
    if (server.remote) {
      status.push({ id: server.id, ok: false, tools: 0, error: `remote MCP 暂未支持：${server.remote}` })
      continue
    }

    // 预检：命令与工作目录是否存在，避免只报一个 ENOENT。
    if (path.isAbsolute(server.command)) {
      try {
        await access(server.command)
      } catch {
        status.push({
          id: server.id,
          ok: false,
          tools: 0,
          error: `命令不存在：${server.command}（cwd=${server.cwd}）`,
        })
        continue
      }
    }
    try {
      await access(server.cwd)
    } catch {
      status.push({
        id: server.id,
        ok: false,
        tools: 0,
        error: `工作目录不存在：${server.cwd}`,
      })
      continue
    }

    const client = new StdioClient(server)
    try {
      await client.connect()
      const list = await client.listTools()
      const prefix = sanitizeName(server.id)
      for (const tool of list) {
        const name = `${prefix}__${sanitizeName(tool.name)}`.slice(0, 64)
        tools.push({
          name,
          description: `[MCP ${server.id}] ${tool.description ?? tool.name}`,
          parameters: (tool.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
          async execute(rawInput) {
            const args = rawInput && typeof rawInput === "object" ? (rawInput as Record<string, unknown>) : {}
            const result = (await client.call(tool.name, args)) as { isError?: boolean }
            const text = resultText(result)
            if (result?.isError) throw new Error(text || `MCP ${server.id}/${tool.name} 返回错误`)
            return { title: `${server.id}/${tool.name}`, output: text }
          },
        })
      }
      clients.push({ id: server.id, client })
      status.push({ id: server.id, ok: true, tools: list.length, pid: client.pid })
    } catch (error) {
      await client.close()
      status.push({
        id: server.id,
        ok: false,
        tools: 0,
        error: `${describe(error)}（command=${server.command} cwd=${server.cwd}）`,
      })
    }
  }

  return {
    tools,
    status,
    async stop() {
      await Promise.all(clients.map((entry) => entry.client.close()))
    },
  }
}
