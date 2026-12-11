// 出站 HTTP：统一走本地代理（HTTP/HTTPS 代理，undici ProxyAgent）。
// 代理关闭时直接使用全局 fetch。所有模型请求与联网工具都必须经过这里。

import { Agent, fetch as undiciFetch, ProxyAgent } from "undici"

export type ProxyConfig = {
  enabled: boolean
  url: string
}

let active: ProxyConfig = { enabled: false, url: "" }
let agent: ProxyAgent | null = null
let issue: string | null = null

// 部分网络环境 IPv6 会连接超时，直连固定走 IPv4。
const directAgent = new Agent({ connect: { family: 4 } })

export function normalizeProxy(config: Partial<ProxyConfig> | undefined): ProxyConfig {
  const url = (config?.url ?? "").trim()
  return { enabled: Boolean(config?.enabled) && Boolean(url), url }
}

export function configureProxy(config: Partial<ProxyConfig> | undefined): void {
  const next = normalizeProxy(config)
  if (next.enabled === active.enabled && next.url === active.url) return

  const previous = agent
  active = next
  agent = null
  issue = null

  if (next.enabled) {
    try {
      const parsed = new URL(next.url)
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        issue =
          parsed.protocol === "socks5:" || parsed.protocol === "socks4:"
            ? "暂不支持 SOCKS 代理，请填写本地 HTTP 代理端口（例如 http://127.0.0.1:7890）"
            : `不支持的代理协议：${parsed.protocol}`
        return
      }
      agent = new ProxyAgent(next.url)
    } catch {
      issue = `代理地址无效：${next.url}`
    }
  }

  if (previous) void previous.close().catch(() => undefined)
}

export function proxyIssue(): string | null {
  return issue
}

export function proxyState(): ProxyConfig & { active: boolean; issue: string | null } {
  return { ...active, active: Boolean(agent), issue }
}

type FetchInit = RequestInit & { dispatcher?: unknown }

export function proxyFetch(url: string, init: FetchInit = {}): Promise<Response> {
  const options: FetchInit = { ...init }
  options.dispatcher = agent ?? directAgent
  // 全局 fetch 与 npm undici 的 dispatcher 不兼容，必须用同一份 undici 的 fetch。
  return undiciFetch(url, options as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>
}
