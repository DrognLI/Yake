// 工具：网页搜索。移植自 opencode 2.4.5 的 WebSearch 设计：
//   - provider 适配器：tavily / exa / firecrawl（MCP tools/call）
//   - 随机选源 + 配额/限流冷却换源，401/403 直接暴露
//   - 输出统一为 { url, title?, published?, content? }
// 参考文件：packages/core/src/websearch.ts、packages/core/src/plugin/websearch/*.ts

import type { ToolDefinition } from "../tool-registry/tool-registry.ts"
import { proxyFetch } from "../http/http.ts"

export type SearchResult = {
  url: string
  title?: string
  published?: number
  content?: string
}

type Credential = { key: string } | undefined

type ProviderImpl = {
  id: string
  name: string
  env: string
  execute: (query: string, credential: Credential, signal: AbortSignal) => Promise<SearchResult[]>
}

const REQUEST_TIMEOUT_MS = 25_000
const MAX_RESPONSE_BYTES = 256 * 1024
const QUOTA_COOLDOWN_MS = 15 * 60_000
const NO_RESULTS = "No search results found. Please try a different query."

class HttpStatusError extends Error {
  readonly status: number
  readonly retryAfter?: string

  constructor(message: string, status: number, retryAfter?: string) {
    super(message)
    this.name = "HttpStatusError"
    this.status = status
    this.retryAfter = retryAfter
  }
}

class McpToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "McpToolError"
  }
}

function fetchWithTimeout(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return proxyFetch(url, { ...init, signal: AbortSignal.any([signal, timeout]) })
}

async function requireOk(response: Response, label: string): Promise<Response> {
  if (response.ok) return response
  const retryAfter = response.headers.get("retry-after") ?? undefined
  throw new HttpStatusError(`${label} HTTP ${response.status}`, response.status, retryAfter)
}

// ---- MCP tools/call（移植自 plugin/websearch/mcp.ts） ----

function parseMcpMessage(text: string): Record<string, unknown> | undefined {
  const candidates = [text.trim(), ...text.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6))]
  for (const candidate of candidates) {
    if (!candidate.startsWith("{")) continue
    let message: unknown
    try {
      message = JSON.parse(candidate)
    } catch {
      continue
    }
    if (!message || typeof message !== "object") continue
    const record = message as Record<string, unknown>
    // 只有带 id 且不带 method 的消息才是本次调用的响应。
    if ("id" in record && !("method" in record)) return record
  }
  return undefined
}

async function mcpCall(
  url: string,
  tool: string,
  args: Record<string, unknown>,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<Record<string, unknown> | undefined> {
  const response = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
    },
    signal,
  )
  await requireOk(response, tool)
  const text = await response.text()
  if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) throw new Error(`${tool} response exceeded ${MAX_RESPONSE_BYTES} bytes`)

  const message = parseMcpMessage(text)
  if (!message) return undefined
  if (message.error && typeof message.error === "object") {
    const detail = (message.error as Record<string, unknown>).message
    throw new Error(typeof detail === "string" ? detail : "MCP request failed")
  }
  const result = message.result
  if (!result || typeof result !== "object") return undefined
  const record = result as Record<string, unknown>
  // MCP 用 200 + isError 表示工具失败（例如 keyless 配额耗尽）。
  if (record.isError) {
    const content = Array.isArray(record.content) ? record.content : []
    const detail = content
      .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>).text : undefined))
      .filter((item): item is string => typeof item === "string")
      .join("\n")
    throw new McpToolError(detail || `${tool} returned an error`)
  }
  return record
}

function mcpText(result: Record<string, unknown> | undefined): string | undefined {
  const content = result?.content
  if (!Array.isArray(content)) return undefined
  for (const item of content) {
    if (item && typeof item === "object") {
      const text = (item as Record<string, unknown>).text
      if (typeof text === "string") return text
    }
  }
  return undefined
}

// ---- provider 适配器 ----

const userAgent = "Yake/0.1 (WebSearch)"

async function tavilySearch(query: string, credential: Credential, signal: AbortSignal): Promise<SearchResult[]> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": userAgent,
    "X-Client-Name": "yake",
    ...(credential ? { Authorization: `Bearer ${credential.key}` } : { "X-Tavily-Access-Mode": "keyless" }),
  }
  const response = await fetchWithTimeout(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ query, search_depth: "basic", chunks_per_source: 3, max_results: 8 }),
    },
    signal,
  )
  await requireOk(response, "Tavily web search")
  const data = (await response.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> }
  return (data.results ?? []).map((item) => ({
    url: item.url ?? "",
    ...(item.title ? { title: item.title } : {}),
    ...(item.content ? { content: item.content } : {}),
  }))
}

function parseExaText(text: string): SearchResult[] {
  return text.split(/\n\n---\n\n/).flatMap((block) => {
    const url = block.match(/^URL:\s*(.+)$/m)?.[1]?.trim()
    if (!url) return []
    const title = block.match(/^Title:\s*(.+)$/m)?.[1]?.trim()
    const publishedText = block.match(/^Published:\s*(.+)$/m)?.[1]?.trim()
    const published = publishedText && publishedText !== "N/A" ? Date.parse(publishedText) : undefined
    const content = block.match(/^(?:Highlights|Text):\s*\n?([\s\S]*)$/m)?.[1]?.trim()
    return [
      {
        url,
        ...(title && title !== "N/A" ? { title } : {}),
        ...(content ? { content } : {}),
        ...(published !== undefined && Number.isFinite(published) ? { published } : {}),
      },
    ]
  })
}

async function exaSearch(query: string, credential: Credential, signal: AbortSignal): Promise<SearchResult[]> {
  const url = new URL("https://mcp.exa.ai/mcp")
  if (credential) url.searchParams.set("exaApiKey", credential.key)
  const result = await mcpCall(url.toString(), "web_search_exa", { query, numResults: 8 }, {}, signal)
  const text = mcpText(result)
  return text ? parseExaText(text) : []
}

async function firecrawlSearch(query: string, credential: Credential, signal: AbortSignal): Promise<SearchResult[]> {
  const headers: Record<string, string> = {
    "User-Agent": userAgent,
    ...(credential ? { Authorization: `Bearer ${credential.key}` } : {}),
  }
  const result = await mcpCall("https://mcp.firecrawl.dev/v2/mcp", "firecrawl_search", { query, limit: 8 }, headers, signal)
  const text = mcpText(result)
  if (!text) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  const data = (parsed as { data?: { web?: Array<{ url?: string; title?: string | null; description?: string | null }> } }).data
  return (data?.web ?? [])
    .filter((item) => typeof item.url === "string")
    .map((item) => ({
      url: item.url as string,
      ...(item.title ? { title: item.title } : {}),
      ...(item.description ? { content: item.description } : {}),
    }))
}

const PROVIDERS: ProviderImpl[] = [
  { id: "tavily", name: "Tavily", env: "TAVILY_API_KEY", execute: tavilySearch },
  { id: "exa", name: "Exa", env: "EXA_API_KEY", execute: exaSearch },
  { id: "firecrawl", name: "Firecrawl", env: "FIRECRAWL_API_KEY", execute: firecrawlSearch },
]

// 冷却表：配额/限流期间跳过该源，401/403 不进入冷却而是直接暴露。
const cooldowns = new Map<string, number>()

function cooldownFor(error: unknown): number | undefined {
  if (error instanceof McpToolError) return Date.now() + QUOTA_COOLDOWN_MS
  if (!(error instanceof HttpStatusError)) return undefined
  if (error.status === 429) {
    const seconds = Number(error.retryAfter)
    if (Number.isFinite(seconds) && seconds >= 0) return Date.now() + seconds * 1000
    return Date.now() + 60_000
  }
  if (error.status === 402 || error.status === 432) return Date.now() + QUOTA_COOLDOWN_MS
  return undefined
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[copy[index], copy[swap]] = [copy[swap], copy[index]]
  }
  return copy
}

export async function searchWeb(query: string, signal: AbortSignal): Promise<{ provider: string; results: SearchResult[] }> {
  const now = Date.now()
  const candidates = shuffle(PROVIDERS).filter((provider) => (cooldowns.get(provider.id) ?? 0) <= now)
  if (!candidates.length) throw new Error("所有搜索源都在冷却中，请稍后再试。")

  let lastError: unknown
  for (const provider of candidates) {
    const credential = process.env[provider.env] ? { key: process.env[provider.env] as string } : undefined
    try {
      const results = await provider.execute(query, credential, signal)
      return { provider: provider.id, results }
    } catch (error) {
      if (signal.aborted) throw error
      lastError = error
      if (error instanceof HttpStatusError && (error.status === 401 || error.status === 403)) throw error
      const until = cooldownFor(error)
      if (until === undefined) {
        if (error instanceof HttpStatusError) throw error
        continue
      }
      cooldowns.set(provider.id, until)
    }
  }
  throw lastError instanceof Error ? lastError : new Error("没有可用的搜索源")
}

export const webSearchTool: ToolDefinition = {
  name: "websearch",
  description: `Search the web using the configured search integrations. Use this for current information beyond knowledge cutoff.

The current year is ${new Date().getFullYear()}. Use this year when searching for recent information or current events.`,
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "Websearch query" },
    },
    required: ["query"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    if (!rawInput || typeof rawInput !== "object") throw new Error("参数必须是对象")
    const query = (rawInput as Record<string, unknown>).query
    if (typeof query !== "string" || !query.trim()) throw new Error("query 必须是非空字符串")

    const { provider, results } = await searchWeb(query.trim(), context.signal)
    if (!results.length) return { output: NO_RESULTS, title: `${provider}: 0 条` }
    return {
      title: `${provider}: ${results.length} 条`,
      output: JSON.stringify(results, null, 2),
    }
  },
}
