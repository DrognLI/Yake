// 设置弹窗：提供商密钥、模型、破甲注入、最大步数。保存后由主进程写入 setting/settings.json。

import type { AppInfo } from "./types.ts"
import type { ProxyStatus } from "../../setting/Yake-API/proxy-check/proxy-check.ts"

export type SettingsPatch = {
  model?: string
  jailbreak?: boolean
  max_steps?: number
  max_retries?: number
  reasoning_effort?: string
  apiKey?: string
  ui_view?: "blueprint" | "desk"
  root_inject?: boolean
  root_password?: string
  proxy?: { enabled?: boolean; url?: string }
}

export type SettingsDialogHandlers = {
  save: (patch: SettingsPatch) => Promise<boolean>
  clearKey: () => Promise<boolean>
  testProxy: (url: string) => Promise<ProxyStatus>
}

export type SettingsDialog = {
  open: () => void
  close: () => void
  update: (info: AppInfo) => void
}

export function createSettingsDialog(root: HTMLElement, handlers: SettingsDialogHandlers): SettingsDialog {
  const backdrop = document.createElement("div")
  backdrop.className = "modal-backdrop"
  backdrop.hidden = true
  backdrop.innerHTML = `
    <div class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="yake-settings-title">
      <div class="modal-head">
        <h2 id="yake-settings-title">设置</h2>
        <button class="modal-close" type="button" aria-label="关闭">×</button>
      </div>

      <div class="settings-layout">
        <nav class="settings-nav">
          <button class="settings-nav-item on" type="button" data-section="provider">提供商</button>
          <button class="settings-nav-item" type="button" data-section="proxy">代理</button>
          <button class="settings-nav-item" type="button" data-section="ui">界面</button>
          <button class="settings-nav-item" type="button" data-section="model">模型</button>
          <button class="settings-nav-item" type="button" data-section="prompt">提示词</button>
          <button class="settings-nav-item" type="button" data-section="runtime">运行</button>
        </nav>

        <div class="settings-content">
          <section class="settings-panel on" data-panel="provider">
            <div class="group-title">提供商 · <span class="provider-name"></span></div>
            <label class="input-label" for="yake-key">API 密钥</label>
            <div class="key-row">
              <input id="yake-key" class="key-input" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴密钥；留空表示不修改" />
              <button class="key-reveal" type="button">显示</button>
            </div>
            <div class="key-meta"></div>
            <button class="key-clear" type="button">清除已保存密钥</button>
          </section>

          <section class="settings-panel" data-panel="proxy">
            <div class="group-title">本地代理</div>
            <label class="switch-row">
              <span class="switch-label">启用本地代理</span>
              <input class="proxy-toggle" type="checkbox" />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
            <input class="proxy-input" spellcheck="false" placeholder="http://127.0.0.1:7890" />
            <div class="proxy-row">
              <button class="proxy-test" type="button">测试代理</button>
              <span class="proxy-hint">测试使用当前输入，不保存</span>
            </div>
            <div class="proxy-result"></div>
          </section>

          <section class="settings-panel" data-panel="ui">
            <div class="group-title">界面视图</div>
            <select class="settings-view">
              <option value="desk">控制台 · 对话 + 证据栏</option>
              <option value="blueprint">图纸 · 工程式</option>
            </select>
            <div class="key-meta">切换即时生效，不影响会话、模型与工具。</div>
          </section>

          <section class="settings-panel" data-panel="model">
            <div class="group-title">模型</div>
            <select class="settings-model"></select>
            <div class="key-meta model-meta"></div>
            <label class="settings-field reasoning-field" hidden>
              <span>思考等级</span>
              <select class="settings-reasoning"></select>
            </label>
            <div class="key-meta reasoning-meta">切换模型后按该模型支持的档位自动调整。</div>
          </section>

          <section class="settings-panel" data-panel="prompt">
            <div class="group-title">提示词</div>
            <label class="switch-row">
              <span class="switch-label">破甲注入</span>
              <input class="jailbreak-toggle" type="checkbox" />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
            <div class="jailbreak-docs"></div>

            <label class="switch-row">
              <span class="switch-label">root 注入</span>
              <input class="root-toggle" type="checkbox" />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
            <input class="key-input root-input" type="password" autocomplete="off" spellcheck="false" placeholder="root 密码；留空表示不修改" />
            <div class="key-meta root-meta"></div>
            <button class="key-clear root-clear" type="button">清除 root 密码</button>
          </section>

          <section class="settings-panel" data-panel="runtime">
            <div class="group-title">运行</div>
            <div class="number-row">
              <span class="input-label">最大步数</span>
              <input class="number-input" type="number" min="1" max="64" />
              <span class="number-hint">单轮工具调用上限</span>
            </div>
            <div class="number-row">
              <span class="input-label">重试次数</span>
              <input class="number-input retry-input" type="number" min="0" max="5" />
              <span class="number-hint">模型请求失败后的重试次数（0-5）</span>
            </div>
          </section>
        </div>
      </div>

      <div class="modal-foot">
        <span class="save-hint"></span>
        <button class="modal-cancel" type="button">关闭</button>
        <button class="modal-save" type="button">保存</button>
      </div>
    </div>
  `
  root.append(backdrop)

  const providerName = backdrop.querySelector<HTMLElement>(".provider-name")!
  const keyInput = backdrop.querySelector<HTMLInputElement>(".key-input")!
  const keyReveal = backdrop.querySelector<HTMLButtonElement>(".key-reveal")!
  const keyMeta = backdrop.querySelector<HTMLElement>(".key-meta")!
  const keyClear = backdrop.querySelector<HTMLButtonElement>(".key-clear")!
  const viewSelect = backdrop.querySelector<HTMLSelectElement>(".settings-view")!
  const modelSelect = backdrop.querySelector<HTMLSelectElement>(".settings-model")!
  const modelMeta = backdrop.querySelector<HTMLElement>(".model-meta")!
  const reasoningField = backdrop.querySelector<HTMLElement>(".reasoning-field")!
  const reasoningSelect = backdrop.querySelector<HTMLSelectElement>(".settings-reasoning")!
  const reasoningMeta = backdrop.querySelector<HTMLElement>(".reasoning-meta")!
  const jailbreakToggle = backdrop.querySelector<HTMLInputElement>(".jailbreak-toggle")!
  const jailbreakDocs = backdrop.querySelector<HTMLElement>(".jailbreak-docs")!
  const rootToggle = backdrop.querySelector<HTMLInputElement>(".root-toggle")!
  const rootInput = backdrop.querySelector<HTMLInputElement>(".root-input")!
  const rootMeta = backdrop.querySelector<HTMLElement>(".root-meta")!
  const rootClear = backdrop.querySelector<HTMLButtonElement>(".root-clear")!
  const proxyToggle = backdrop.querySelector<HTMLInputElement>(".proxy-toggle")!
  const proxyInput = backdrop.querySelector<HTMLInputElement>(".proxy-input")!
  const proxyTest = backdrop.querySelector<HTMLButtonElement>(".proxy-test")!
  const proxyResult = backdrop.querySelector<HTMLElement>(".proxy-result")!
  const stepsInput = backdrop.querySelector<HTMLInputElement>(".number-input")!
  const retryInput = backdrop.querySelector<HTMLInputElement>(".retry-input")!
  const navItems = [...backdrop.querySelectorAll<HTMLButtonElement>(".settings-nav-item")]
  const panels = [...backdrop.querySelectorAll<HTMLElement>(".settings-panel")]
  const saveButton = backdrop.querySelector<HTMLButtonElement>(".modal-save")!
  const cancelButton = backdrop.querySelector<HTMLButtonElement>(".modal-cancel")!
  const closeButton = backdrop.querySelector<HTMLButtonElement>(".modal-close")!
  const saveHint = backdrop.querySelector<HTMLElement>(".save-hint")!

  for (const item of navItems) {
    item.addEventListener("click", () => {
      navItems.forEach((entry) => entry.classList.toggle("on", entry === item))
      panels.forEach((panel) => panel.classList.toggle("on", panel.dataset.panel === item.dataset.section))
    })
  }

  let info: AppInfo | null = null
  let closeTimer: ReturnType<typeof setTimeout> | undefined
  let busy = false

  const setHint = (text: string) => {
    saveHint.textContent = text
  }

  const qualityLabel: Record<ProxyStatus["quality"], string> = {
    excellent: "优",
    good: "良",
    fair: "一般",
    poor: "差",
    unknown: "未知",
  }

  const badge = (text: string) => {
    const span = document.createElement("span")
    span.className = "proxy-badge"
    span.textContent = text
    return span
  }

  const renderProxyStatus = (status: ProxyStatus) => {
    proxyResult.innerHTML = ""
    const line = document.createElement("div")
    line.className = `proxy-line${status.ok ? "" : " is-error"}`
    if (!status.ok) {
      line.textContent = status.error ?? "代理不可用"
      proxyResult.append(line)
      return
    }

    if (status.countryCode) line.append(badge(status.countryCode))
    const place = document.createElement("span")
    place.textContent = `${status.country ?? "未知"}${status.city ? ` · ${status.city}` : ""}`
    line.append(place)
    if (status.latencyMs !== undefined) {
      line.append(badge(`${status.latencyMs} ms${status.jitterMs !== undefined ? ` ±${status.jitterMs}` : ""}`))
    }
    line.append(badge(`质量 ${qualityLabel[status.quality]}`))
    if (status.purity !== undefined) line.append(badge(`纯净度 ${status.purity}`))
    proxyResult.append(line)

    const detail = document.createElement("div")
    detail.className = "proxy-detail"
    detail.textContent = [
      status.ip ? `IP ${status.ip}` : "",
      status.asn ?? "",
      status.isp ?? "",
      `探测 ${status.probes.ok}/${status.probes.total}`,
    ]
      .filter(Boolean)
      .join(" · ")
    proxyResult.append(detail)

    const flags = document.createElement("div")
    flags.className = "proxy-detail"
    flags.textContent = `代理 ${status.flags.proxy ? "是" : "否"} · 机房 ${status.flags.hosting ? "是" : "否"} · 移动 ${status.flags.mobile ? "是" : "否"}`
    proxyResult.append(flags)
  }

  type ReasoningModel = {
    reasoningSupported?: boolean
    reasoningEfforts?: string[]
    reasoningDefault?: string
  }

  const renderReasoning = (model: ReasoningModel, current?: string) => {
    const efforts = model.reasoningEfforts ?? []
    const adjustable = model.reasoningSupported === true && efforts.length > 0
    reasoningField.hidden = !adjustable
    reasoningSelect.innerHTML = ""
    if (!adjustable) {
      reasoningMeta.textContent = model.reasoningSupported
        ? "当前模型不支持选择思考档位，由服务端决定。"
        : "当前模型不支持思考等级。"
      return
    }
    const fallback = document.createElement("option")
    fallback.value = ""
    fallback.textContent = `默认${model.reasoningDefault ? `（${model.reasoningDefault}）` : ""}`
    reasoningSelect.append(fallback)
    for (const effort of efforts) {
      const option = document.createElement("option")
      option.value = effort
      option.textContent = effort
      reasoningSelect.append(option)
    }
    reasoningSelect.value = current && efforts.includes(current) ? current : ""
    reasoningMeta.textContent = `可选：${efforts.join(" / ")}。保存后对下一次请求生效。`
  }

  modelSelect.addEventListener("change", () => {
    const next = info
    if (!next) return
    const selected = next.models.find((model) => model.id === modelSelect.value)
    if (!selected) return
    const current = selected.id === next.model.id ? next.model.reasoningEffort : selected.reasoningDefault
    renderReasoning(selected, current)
  })

  const render = (next: AppInfo) => {
    info = next
    providerName.textContent = next.provider.name
    viewSelect.value = next.ui.view
    modelSelect.innerHTML = ""
    for (const model of next.models) {
      const option = document.createElement("option")
      option.value = model.id
      option.textContent = model.name
      modelSelect.append(option)
    }
    if (next.models.some((model) => model.id === next.model.id)) modelSelect.value = next.model.id
    modelMeta.textContent = `${next.model.id}${next.model.reasoningEffort ? ` · reasoning ${next.model.reasoningEffort}` : ""}`

    renderReasoning(next.model, next.model.reasoningEffort)

    const sourceText =
      next.keySource === "settings"
        ? "已保存在 setting/settings.json"
        : next.keySource === "env"
          ? `来自环境变量 ${next.keyEnv}`
          : next.keySource === "config"
            ? "来自提供商默认配置"
            : "尚未配置"
    keyMeta.textContent = next.keyConfigured
      ? `${sourceText}（···${next.keyPreview}）。留空保存不会修改。`
      : `未配置。填写后保存，密钥写入 setting/settings.json。`
    keyClear.disabled = next.keySource !== "settings"

    proxyToggle.checked = next.proxy.enabled
    if (document.activeElement !== proxyInput) proxyInput.value = next.proxy.url

    rootToggle.checked = next.root.enabled
    rootMeta.textContent = next.root.configured ? "已保存 root 密码；留空保存不会修改。" : "未保存 root 密码。"
    rootClear.disabled = !next.root.configured

    jailbreakToggle.checked = next.jailbreak.enabled
    jailbreakToggle.disabled = next.jailbreak.available.length === 0
    jailbreakDocs.textContent = next.jailbreak.available.length
      ? `可用文档：${next.jailbreak.available.map((doc) => `${doc.vendor}/${doc.model}`).join("、")}${next.jailbreak.injected ? ` · 当前已注入 ${next.jailbreak.doc}` : ""}`
      : "未发现破甲文档（setting/models/jailbreak/<厂商>/<模型ID>.md）"

    if (document.activeElement !== stepsInput) stepsInput.value = String(next.maxSteps)
    if (document.activeElement !== retryInput) retryInput.value = String(next.maxRetries)
  }

  const close = () => {
    if (closeTimer) clearTimeout(closeTimer)
    closeTimer = undefined
    backdrop.hidden = true
    setHint("")
    keyInput.value = ""
    keyInput.type = "password"
    keyReveal.textContent = "显示"
  }

  const open = () => {
    if (info) render(info)
    backdrop.hidden = false
    setHint("")
    setTimeout(() => keyInput.focus(), 0)
  }

  const persist = async (patch: SettingsPatch) => {
    if (busy) return
    busy = true
    saveButton.disabled = true
    keyClear.disabled = true
    try {
      const saved = await handlers.save(patch)
      if (saved) {
        keyInput.value = ""
        rootInput.value = ""
        keyInput.type = "password"
        keyReveal.textContent = "显示"
        setHint("已保存")
        closeTimer = setTimeout(close, 600)
        return true
      }
      return false
    } finally {
      busy = false
      saveButton.disabled = false
      if (info) keyClear.disabled = info.keySource !== "settings"
    }
  }

  keyReveal.addEventListener("click", () => {
    const reveal = keyInput.type === "password"
    keyInput.type = reveal ? "text" : "password"
    keyReveal.textContent = reveal ? "隐藏" : "显示"
  })

  keyClear.addEventListener("click", () => {
    void persist({ apiKey: "" })
  })

  rootClear.addEventListener("click", () => {
    void persist({ root_password: "" })
  })

  proxyTest.addEventListener("click", async () => {
    const url = proxyInput.value.trim()
    proxyTest.disabled = true
    proxyTest.textContent = "测试中…"
    try {
      renderProxyStatus(await handlers.testProxy(url))
    } catch (error) {
      renderProxyStatus({
        ok: false,
        url,
        quality: "unknown",
        flags: {},
        probes: { ok: 0, total: 0 },
        checkedAt: Date.now(),
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      proxyTest.disabled = false
      proxyTest.textContent = "测试代理"
    }
  })

  saveButton.addEventListener("click", () => {
    const patch: SettingsPatch = {
      model: modelSelect.value,
      jailbreak: jailbreakToggle.checked,
      max_steps: Number(stepsInput.value) || 16,
      max_retries: Math.min(5, Math.max(0, Number(retryInput.value) || 0)),
      ui_view: viewSelect.value as SettingsPatch["ui_view"],
      root_inject: rootToggle.checked,
      proxy: { enabled: proxyToggle.checked, url: proxyInput.value.trim() },
    }
    if (!reasoningField.hidden) patch.reasoning_effort = reasoningSelect.value
    const key = keyInput.value.trim()
    if (key) patch.apiKey = key
    const root = rootInput.value.trim()
    if (root) patch.root_password = root
    void persist(patch)
  })

  closeButton.addEventListener("click", close)
  cancelButton.addEventListener("click", close)
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close()
  })
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !backdrop.hidden) close()
  })

  return {
    open,
    close,
    update(next) {
      info = next
      if (!backdrop.hidden) render(next)
    },
  }
}
