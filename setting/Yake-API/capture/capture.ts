// 工具：capture_site。用隐藏浏览器打开目标页，抓 XHR/Fetch 接口，保存 JS 与响应体，
// 并把接口/headers/cookie/data 写入证据链（.Yake/evidence.json）。

import { BrowserWindow } from "electron"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import type { ToolDefinition } from "../tool-registry/tool-registry.ts"
import { evidencePathFromUrl, type EvidenceApiInput, type EvidenceFieldInput } from "../evidence/evidence.ts"
import { proxyState } from "../http/http.ts"

type CaptureInput = {
  url: string
  waitMs?: number
  userAgent?: string
  include?: string
  exclude?: string
}

type CapturedRequest = {
  requestId: string
  url: string
  method: string
  type: string
  status?: number
  mime?: string
  headers: Record<string, string>
  postData?: string
  initiator?: string
  file?: string
  bodyPreview?: string
}

const MAX_BODY = 2_000_000
const MAX_SCRIPTS = 60
const MAX_XHR = 40
const MAX_REQUESTS = 300

const debug = process.env.YAKE_CAPTURE_DEBUG
  ? (...args: unknown[]) => console.log("[capture]", ...args)
  : () => undefined

function readInput(input: unknown): CaptureInput {
  if (!input || typeof input !== "object") throw new Error("参数必须是对象")
  const record = input as Record<string, unknown>
  if (typeof record.url !== "string" || !/^https?:\/\//i.test(record.url)) {
    throw new Error("url 必须是 http(s) 地址")
  }
  const waitMs = typeof record.waitMs === "number" ? record.waitMs : 4000
  return {
    url: record.url,
    waitMs: Math.min(Math.max(500, waitMs), 30_000),
    userAgent: typeof record.userAgent === "string" ? record.userAgent : undefined,
    include: typeof record.include === "string" && record.include.trim() ? record.include.trim() : undefined,
    exclude: typeof record.exclude === "string" && record.exclude.trim() ? record.exclude.trim() : undefined,
  }
}

// 默认排除埋点/统计类请求；业务接口通常返回 JSON 且非空。
const NOISE = /(analytics|tracking|track\b|beacon|stats?|metrics|heartbeat|ping\b|sentry|gtag|google-analytics|doubleclick|hotjar|umeng|bugly)/i

function compile(value: string | undefined, label: string): RegExp | undefined {
  if (!value) return undefined
  try {
    return new RegExp(value, "i")
  } catch (error) {
    throw new Error(`${label} 不是合法正则：${error instanceof Error ? error.message : String(error)}`)
  }
}

function isEmptyJson(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as unknown
    if (Array.isArray(parsed)) return parsed.length === 0
    if (parsed && typeof parsed === "object") return Object.keys(parsed as object).length === 0
  } catch {
    // 非 JSON 文本不按空处理
  }
  return false
}

function isRelevant(entry: CapturedRequest, include?: RegExp, exclude?: RegExp): boolean {
  if (entry.type !== "XHR" && entry.type !== "Fetch") return false
  if (!entry.status || entry.status < 200 || entry.status >= 300) return false
  if (!entry.mime || !/json/i.test(entry.mime)) return false
  if (!entry.file) return false
  const body = entry.bodyPreview?.trim() ?? ""
  if (!body || isEmptyJson(body)) return false
  if (NOISE.test(entry.url)) return false
  if (exclude?.test(entry.url)) return false
  if (include && !include.test(entry.url)) return false
  return true
}

function fileBase(url: string, fallback: string): string {
  try {
    const name = new URL(url).pathname.split("/").filter(Boolean).pop() ?? fallback
    return name.replace(/[^\w.\-]+/g, "_").slice(0, 80) || fallback
  } catch {
    return fallback
  }
}

function isTextMime(mime: string | undefined): boolean {
  if (!mime) return true
  return /json|javascript|ecmascript|text|xml|html|x-www-form-urlencoded/i.test(mime)
}

function cookieFields(headers: Record<string, string>): EvidenceFieldInput[] {
  const cookie = headers.cookie ?? headers.Cookie
  if (!cookie) return []
  return cookie
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const index = part.indexOf("=")
      return index >= 0
        ? { key: part.slice(0, index).trim(), value: part.slice(index + 1).trim() }
        : { key: part, value: "" }
    })
    .filter((field) => field.key)
}

function dataFields(postData: string | undefined): EvidenceFieldInput[] {
  if (!postData) return []
  const trimmed = postData.trim()
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return Object.entries(parsed as Record<string, unknown>).map(([key, value]) => ({
          key,
          value: typeof value === "string" ? value : JSON.stringify(value),
        }))
      }
    } catch {
      // 非法 JSON，按原文保存
    }
  }
  if (postData.includes("=")) {
    try {
      const params = new URLSearchParams(postData)
      return [...params.entries()].map(([key, value]) => ({ key, value }))
    } catch {
      // 忽略
    }
  }
  return [{ key: "body", value: trimmed }]
}

async function runCapture(input: CaptureInput, workspace: string) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const root = path.join(workspace, ".Yake", "capture", stamp)
  const scriptsDir = path.join(root, "scripts")
  const xhrDir = path.join(root, "xhr")
  await mkdir(scriptsDir, { recursive: true })
  await mkdir(xhrDir, { recursive: true })
  debug("dirs ready", root)

  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      images: false,
      backgroundThrottling: false,
      // 每次抓包独立 session，避免污染应用本身与其它抓包。
      partition: `yake-capture-${Date.now()}`,
    },
  })

  const proxy = proxyState()
  if (proxy.active && proxy.url) {
    await window.webContents.session.setProxy({ proxyRules: proxy.url })
  }

  debug("window created")
  const debuggerSession = window.webContents.debugger
  const requests = new Map<string, CapturedRequest>()
  const pending = new Set<Promise<void>>()
  let scriptCount = 0
  let xhrCount = 0

  const saveBody = async (entry: CapturedRequest) => {
    if (!entry.requestId) return
    if (entry.type === "Script" && scriptCount >= MAX_SCRIPTS) return
    if ((entry.type === "XHR" || entry.type === "Fetch") && xhrCount >= MAX_XHR) return
    if (!isTextMime(entry.mime)) return

    try {
      const result = (await debuggerSession.sendCommand("Network.getResponseBody", {
        requestId: entry.requestId,
      })) as { body: string; base64Encoded: boolean }
      if (!result?.body || result.body.length > MAX_BODY) return
      const text = result.base64Encoded ? Buffer.from(result.body, "base64").toString("utf8") : result.body
      entry.bodyPreview = text.slice(0, 4096)

      const isScript = entry.type === "Script"
      const dir = isScript ? scriptsDir : xhrDir
      const index = isScript ? ++scriptCount : ++xhrCount
      const suffix = isScript ? "" : ".txt"
      const name = `${String(index).padStart(2, "0")}-${fileBase(entry.url, isScript ? "script.js" : "response")}${suffix}`
      const absolute = path.join(dir, name)
      await writeFile(absolute, text, "utf8")
      entry.file = path.relative(workspace, absolute)
    } catch {
      // 二进制/已被释放的响应体直接跳过
    }
  }

  const onMessage = (_event: unknown, method: string, params: Record<string, unknown>) => {
    if (method === "Network.requestWillBeSent") {
      if (requests.size >= MAX_REQUESTS) return
      const request = params.request as { url?: string; method?: string; headers?: Record<string, string>; postData?: string } | undefined
      if (!request?.url || !/^https?:\/\//i.test(request.url)) return
      const requestId = String(params.requestId ?? "")
      const initiator = params.initiator as { stack?: { callFrames?: Array<{ url?: string }> } } | undefined
      requests.set(requestId, {
        requestId,
        url: request.url,
        method: request.method ?? "GET",
        type: String(params.type ?? "Other"),
        headers: request.headers ?? {},
        postData: request.postData,
        initiator: initiator?.stack?.callFrames?.[0]?.url,
      })
      return
    }

    if (method === "Network.responseReceived") {
      const requestId = String(params.requestId ?? "")
      const entry = requests.get(requestId)
      const response = params.response as { status?: number; mimeType?: string } | undefined
      if (!entry || !response) return
      entry.status = response.status
      entry.mime = response.mimeType
      return
    }

    if (method === "Network.loadingFinished") {
      const requestId = String(params.requestId ?? "")
      const entry = requests.get(requestId)
      if (!entry) return
      const task = saveBody(entry).finally(() => pending.delete(task))
      pending.add(task)
    }
  }

  let navigationTimedOut = false
  try {
    // 隐藏窗口必须先有一次导航，CDP 才会在渲染进程里生效，否则 sendCommand 会挂住。
    await window.loadURL("about:blank")
    debuggerSession.attach("1.3")
    debug("debugger attached")
    await debuggerSession.sendCommand("Network.enable")
    await debuggerSession.sendCommand("Page.enable")
    debug("network enabled")
    debuggerSession.on("message", onMessage)

    const userAgent =
      input.userAgent ??
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    debug("loading", input.url)
    // 重页面（长连接、广告、埋点）可能永远到不了 did-finish-load。
    // 超时只停止等待，不丢弃已经抓到的请求；否则整次抓包会白跑。
    await Promise.race([
      window.loadURL(input.url, { userAgent }).catch((error) => {
        debug("load error", error)
      }),
      new Promise<void>((resolve) => {
        setTimeout(() => {
          navigationTimedOut = true
          resolve()
        }, 30_000)
      }),
    ])
    debug(navigationTimedOut ? "load timeout, capture partial" : "loaded")
    await new Promise((resolve) => setTimeout(resolve, input.waitMs))
    debug("wait done, pending bodies", pending.size)
    await Promise.allSettled([...pending])
  } finally {
    cleanupDebugger(debuggerSession)
    if (!window.isDestroyed()) window.destroy()
  }

  const captured = [...requests.values()]
  const scriptByUrl = new Map(captured.filter((entry) => entry.file && entry.type === "Script").map((entry) => [entry.url, entry]))

  const include = compile(input.include, "include")
  const exclude = compile(input.exclude, "exclude")

  const apis: EvidenceApiInput[] = []
  for (const entry of captured) {
    // 只保留与目标相关的业务接口：JSON、2xx、有内容、非埋点。
    if (!isRelevant(entry, include, exclude)) continue
    const initiatorScript = entry.initiator ? scriptByUrl.get(entry.initiator) : undefined
    apis.push({
      method: entry.method,
      url: entry.url,
      path: evidencePathFromUrl(entry.url),
      name: fileBase(entry.url, "api"),
      sourceFile: initiatorScript ? fileBase(initiatorScript.url, "script.js") : entry.initiator,
      localPath: initiatorScript?.file,
      status: "todo",
      notes: entry.status ? `HTTP ${entry.status}` : undefined,
      groups: [
        {
          kind: "headers",
          fields: Object.entries(entry.headers)
            .filter(([key]) => !key.startsWith(":"))
            .map(([key, value]) => ({ key, value: String(value) })),
        },
        { kind: "cookie", fields: cookieFields(entry.headers) },
        { kind: "data", fields: dataFields(entry.postData) },
      ],
    })
  }

  await writeFile(
    path.join(root, "capture.json"),
    `${JSON.stringify(
      {
        url: input.url,
        capturedAt: new Date().toISOString(),
        requests: captured.map((entry) => ({
          method: entry.method,
          url: entry.url,
          type: entry.type,
          status: entry.status,
          mime: entry.mime,
          file: entry.file,
        })),
      },
      null,
      2,
    )}\n`,
    "utf8",
  )

  return {
    root,
    apis,
    captured,
    scripts: captured.filter((entry) => entry.type === "Script" && entry.file),
    navigationTimedOut,
  }
}

function cleanupDebugger(session: Electron.Debugger) {
  try {
    session.removeAllListeners("message")
  } catch {
    // ignore
  }
  if (session.isAttached()) {
    try {
      session.detach()
    } catch {
      // ignore
    }
  }
}

export const captureSiteTool: ToolDefinition = {
  name: "capture_site",
  description:
    "Open a URL in a hidden browser, capture XHR/Fetch requests, save JS and response bodies under .Yake/capture, and write API evidence (headers/cookie/data) to the current session's evidence file. Use this to locate the target data interface and pull its JS for analysis.",
  parameters: {
    type: "object",
    properties: {
      url: { type: "string", description: "要打开的页面地址（http/https）" },
      waitMs: { type: "number", description: "页面加载后再等待多久抓 XHR，默认 4000ms，最大 30000ms" },
      userAgent: { type: "string", description: "可选 UA，默认 Chrome 131" },
      include: { type: "string", description: "只保留 URL 匹配该正则的接口（用来锁定目标数据接口）" },
      exclude: { type: "string", description: "排除 URL 匹配该正则的接口" },
    },
    required: ["url"],
    additionalProperties: false,
  },

  async execute(rawInput, context) {
    const input = readInput(rawInput)
    const result = await runCapture(input, context.workspace)
    await context.evidence.upsertApis(result.apis)

    const relativeRoot = path.relative(context.workspace, result.root)
    const xhrCount = result.captured.filter((entry) => entry.type === "XHR" || entry.type === "Fetch").length
    const summary = {
      ok: true,
      url: input.url,
      dir: relativeRoot,
      requests: result.captured.length,
      xhr: xhrCount,
      filtered: Math.max(0, xhrCount - result.apis.length),
      scripts: result.scripts.map((entry) => entry.file),
      apis: result.apis.map((api) => `${api.method} ${api.path}`),
      evidence: path.relative(context.workspace, context.evidence.file),
      warning: result.navigationTimedOut ? "页面加载超时，已按已捕获的请求继续" : undefined,
    }

    return {
      title: `capture ${result.apis.length} apis · ${result.scripts.length} scripts`,
      output: JSON.stringify(summary, null, 2),
    }
  },
}

export { runCapture }
