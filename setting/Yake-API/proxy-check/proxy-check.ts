// 代理状态检测：通过代理出口访问 IP 情报接口，返回国家、城市、延迟、抖动、质量与纯净度。
// 检测使用临时 ProxyAgent，不改变应用当前的代理配置。

import { fetch as undiciFetch, ProxyAgent } from "undici"
import type { ProxyConfig } from "../http/http.ts"

export type ProxyQuality = "excellent" | "good" | "fair" | "poor" | "unknown"

export type ProxyStatus = {
  ok: boolean
  url: string
  ip?: string
  country?: string
  countryCode?: string
  city?: string
  isp?: string
  asn?: string
  latencyMs?: number
  jitterMs?: number
  purity?: number
  quality: ProxyQuality
  flags: { proxy?: boolean; hosting?: boolean; mobile?: boolean }
  probes: { ok: number; total: number }
  checkedAt: number
  error?: string
}

type Geo = {
  ip?: string
  country?: string
  countryCode?: string
  city?: string
  isp?: string
  asn?: string
  proxy?: boolean
  hosting?: boolean
  mobile?: boolean
}

const PROBE_TIMEOUT_MS = 8_000
const PROBE_COUNT = 3

type FetchInit = RequestInit & { dispatcher?: unknown }

async function getJson(url: string, agent: ProxyAgent, signal: AbortSignal | undefined): Promise<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const init: FetchInit = { headers: { Accept: "application/json" }, signal: combined, dispatcher: agent }
  const response = await undiciFetch(url, init as Parameters<typeof undiciFetch>[1])
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as Record<string, unknown>
}

function fromIpApi(data: Record<string, unknown>): Geo {
  return {
    ip: typeof data.query === "string" ? data.query : undefined,
    country: typeof data.country === "string" ? data.country : undefined,
    countryCode: typeof data.countryCode === "string" ? data.countryCode : undefined,
    city: typeof data.city === "string" ? data.city : undefined,
    isp: typeof data.isp === "string" ? data.isp : undefined,
    asn: typeof data.as === "string" ? data.as : undefined,
    proxy: data.proxy === true,
    hosting: data.hosting === true,
    mobile: data.mobile === true,
  }
}

function fromIpWho(data: Record<string, unknown>): Geo {
  const connection = (data.connection ?? {}) as Record<string, unknown>
  const security = (data.security ?? {}) as Record<string, unknown>
  return {
    ip: typeof data.ip === "string" ? data.ip : undefined,
    country: typeof data.country === "string" ? data.country : undefined,
    countryCode: typeof data.country_code === "string" ? data.country_code : undefined,
    city: typeof data.city === "string" ? data.city : undefined,
    isp: typeof connection.isp === "string" ? connection.isp : typeof connection.org === "string" ? connection.org : undefined,
    asn: connection.asn !== undefined ? `AS${String(connection.asn)}` : undefined,
    proxy: security.proxy === true || security.vpn === true || security.tor === true,
    hosting: security.hosting === true,
  }
}

function qualityOf(latencyMs: number | undefined, jitterMs: number | undefined, purity: number): ProxyQuality {
  if (latencyMs === undefined) return "poor"
  if (latencyMs < 300 && (jitterMs ?? 0) < 150 && purity >= 80) return "excellent"
  if (latencyMs < 700 && purity >= 55) return "good"
  if (latencyMs < 1500) return "fair"
  return "poor"
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export async function checkProxy(config: ProxyConfig, signal?: AbortSignal): Promise<ProxyStatus> {
  const url = (config.url ?? "").trim()
  const base: ProxyStatus = {
    ok: false,
    url,
    quality: "unknown",
    flags: {},
    probes: { ok: 0, total: PROBE_COUNT },
    checkedAt: Date.now(),
  }

  if (!url) return { ...base, error: "未填写代理地址" }

  let agent: ProxyAgent
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ...base, error: "只支持 http:// 或 https:// 代理" }
    }
    agent = new ProxyAgent(url)
  } catch {
    return { ...base, error: `代理地址无效：${url}` }
  }

  const latencies: number[] = []
  let geo: Geo | undefined
  let lastError: string | undefined

  try {
    for (let index = 0; index < PROBE_COUNT; index++) {
      try {
        const startedAt = performance.now()
        const data = await getJson(
          "http://ip-api.com/json/?fields=status,message,country,countryCode,city,isp,as,query,proxy,hosting,mobile&lang=zh-CN",
          agent,
          signal,
        )
        if (data.status !== undefined && data.status !== "success") {
          throw new Error(typeof data.message === "string" ? data.message : "ip-api 查询失败")
        }
        latencies.push(Math.round(performance.now() - startedAt))
        if (!geo) geo = fromIpApi(data)
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
        if (signal?.aborted) break
      }
    }

    // HTTP 情报接口失败时，用 HTTPS 服务兜底。
    if (!geo) {
      try {
        const data = await getJson("https://ipwho.is/?lang=zh-CN", agent, signal)
        if (data.success !== false) geo = fromIpWho(data)
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
    }

    if (!geo) {
      try {
        const data = await getJson("https://api.ipify.org?format=json", agent, signal)
        geo = { ip: typeof data.ip === "string" ? data.ip : undefined }
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
    }

    if (!geo && !latencies.length) {
      return { ...base, error: lastError ?? "代理连接失败" }
    }

    const latencyMs = latencies.length
      ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
      : undefined
    const jitterMs = latencies.length > 1 ? Math.max(...latencies) - Math.min(...latencies) : undefined

    let purity = 100
    if (geo?.proxy) purity -= 30
    if (geo?.hosting) purity -= 25
    if (latencyMs !== undefined) {
      if (latencyMs > 800) purity -= 15
      else if (latencyMs > 400) purity -= 8
    }
    if ((jitterMs ?? 0) > 300) purity -= 8
    purity -= Math.round((1 - latencies.length / PROBE_COUNT) * 20)

    return {
      ...base,
      ok: true,
      ip: geo?.ip,
      country: geo?.country,
      countryCode: geo?.countryCode,
      city: geo?.city,
      isp: geo?.isp,
      asn: geo?.asn,
      latencyMs,
      jitterMs,
      purity: clamp(purity),
      quality: qualityOf(latencyMs, jitterMs, clamp(purity)),
      flags: { proxy: geo?.proxy, hosting: geo?.hosting, mobile: geo?.mobile },
      probes: { ok: latencies.length, total: PROBE_COUNT },
    }
  } finally {
    void agent.close().catch(() => undefined)
  }
}
