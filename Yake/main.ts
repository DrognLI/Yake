// Yake 入口：确定项目根目录、拉起主进程服务、创建桌面窗口。
// 业务代码不在本文件内，全部位于 setting/Yake-API/<功能>/。

import { app, BrowserWindow, dialog } from "electron"
import dns from "node:dns"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createWindow } from "./UI/window.ts"
import type { AppContainer } from "../setting/Yake-API/app/app.ts"
import type { AppEvent } from "../setting/Yake-API/ipc/ipc.ts"

const APP_DIR = path.dirname(fileURLToPath(import.meta.url))
// 打包后 config 模块无法从 import.meta.url 反推项目根，入口先注入。
process.env.YAKE_ROOT = path.resolve(APP_DIR, "..")

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  if (index >= 0) return process.argv[index + 1]
  const prefixed = process.argv.find((arg) => arg.startsWith(`${name}=`))
  return prefixed?.slice(name.length + 1)
}

// 工作区：--workspace 参数 > YAKE_WORKSPACE 环境变量 > 当前目录。
const workspace = argValue("--workspace") ?? process.env.YAKE_WORKSPACE ?? process.cwd()
process.env.YAKE_WORKSPACE = path.resolve(workspace)

// 部分网络环境下 IPv6 连接会超时，强制 IPv4 优先。
dns.setDefaultResultOrder("ipv4first")

const SMOKE = process.argv.includes("--smoke")
if (SMOKE) app.disableHardwareAcceleration()

let container: AppContainer | null = null

function broadcast(event: AppEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send("yake:event", event)
  }
}

async function start(): Promise<void> {
  const { bootstrap } = await import("../setting/Yake-API/app/app.ts")
  const { registerIpc } = await import("../setting/Yake-API/ipc/ipc.ts")

  container = await bootstrap((event) => broadcast(event))
  registerIpc(container, broadcast)

  const window = createWindow(APP_DIR)
  window.webContents.on("console-message", (...args: unknown[]) => {
    console.log("[renderer]", args.slice(1).map((value) => (typeof value === "object" ? JSON.stringify(value) : String(value))).join(" "))
  })

  if (SMOKE) {
    window.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        try {
          // 等渲染进程挂载完成，避免冷启动时截到空白页。
          for (let attempt = 0; attempt < 80; attempt++) {
            const mounted = await window.webContents
              .executeJavaScript(`Boolean(document.querySelector(".desk-shell, .bp-shell"))`)
              .catch(() => false)
            if (mounted) break
            await new Promise((resolve) => setTimeout(resolve, 100))
          }
          const prompt = process.env.YAKE_SMOKE_PROMPT
          if (prompt) {
            await window.webContents.executeJavaScript(`window.yake.prompt(${JSON.stringify(prompt)})`)
            const wait = Number(process.env.YAKE_SMOKE_WAIT ?? 800)
            await new Promise((resolve) => setTimeout(resolve, Number.isFinite(wait) ? wait : 800))
          }
          if (process.env.YAKE_SMOKE_MCP_RELOAD) {
            await window.webContents.executeJavaScript(`document.querySelector(".mcp-reload")?.click()`)
            await new Promise((resolve) => setTimeout(resolve, 1200))
          }
          if (process.env.YAKE_SMOKE_EXPAND_RAIL) {
            await window.webContents.executeJavaScript(`document.querySelector(".dr-expand")?.click()`)
            await new Promise((resolve) => setTimeout(resolve, 200))
          }
          const clickSession = process.env.YAKE_SMOKE_SESSION_CLICK
          if (clickSession) {
            await window.webContents.executeJavaScript(
              `document.querySelectorAll(".side-session")[${Number(clickSession)}]?.click()`,
            )
            await new Promise((resolve) => setTimeout(resolve, 600))
          }
          const smokeSide = process.env.YAKE_SMOKE_SIDE
          if (smokeSide) {
            await window.webContents.executeJavaScript(
              `document.querySelector('.side-tab[data-side=${JSON.stringify(smokeSide)}]')?.click()`,
            )
            await new Promise((resolve) => setTimeout(resolve, 200))
          }
          const smokeTab = process.env.YAKE_SMOKE_TAB
          if (smokeTab) {
            await window.webContents.executeJavaScript(
              `document.querySelector('.desk-tab[data-tab=${JSON.stringify(smokeTab)}]')?.click()`,
            )
            await new Promise((resolve) => setTimeout(resolve, 200))
          }
          const smokeSearch = process.env.YAKE_SMOKE_SEARCH
          if (smokeSearch !== undefined) {
            await window.webContents.executeJavaScript(`(() => {
              document.querySelector(".side-search-toggle")?.click()
              const input = document.querySelector(".side-search-input")
              if (!input) return
              input.value = ${JSON.stringify(smokeSearch)}
              input.dispatchEvent(new Event("input", { bubbles: true }))
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 300))
          }
          if (process.env.YAKE_SMOKE_SKILL_EXPAND) {
            await window.webContents.executeJavaScript(
              `document.querySelector(".desk-skill-card")?.click()`,
            )
            await new Promise((resolve) => setTimeout(resolve, 500))
          }
          if (process.env.YAKE_SMOKE_EVIDENCE_EXPAND) {
            await window.webContents.executeJavaScript(
              `document.querySelectorAll(".de-group-head").forEach((node) => node.click())`,
            )
            await new Promise((resolve) => setTimeout(resolve, 300))
          }
          if (process.env.YAKE_SMOKE_FIELD_EXPAND) {
            await window.webContents.executeJavaScript(
              `document.querySelector(".de-field.expandable")?.click()`,
            )
            await new Promise((resolve) => setTimeout(resolve, 300))
          }
          if (process.env.YAKE_SMOKE_EVIDENCE_TIP) {
            await window.webContents.executeJavaScript(
              `document.querySelector(".de-val[data-full]")?.dispatchEvent(new MouseEvent("mouseenter"))`,
            )
            await new Promise((resolve) => setTimeout(resolve, 1300))
          }
          if (process.env.YAKE_SMOKE_MENU) {
            await window.webContents.executeJavaScript(`(() => {
              const el = document.querySelector(".msg.user")
              if (!el) return
              el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 640, clientY: 320 }))
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 500))
          }
          if (process.env.YAKE_SMOKE_DELETE) {
            await window.webContents.executeJavaScript(`(async () => {
              const state = await window.yake.session()
              await window.yake.deleteSession(state.session.id)
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 700))
          }
          const smokeAction = process.env.YAKE_SMOKE_ACTION
          if (smokeAction) {
            await window.webContents.executeJavaScript(`(async () => {
              const state = await window.yake.session()
              const message = state.session.messages.find((entry) => entry.role === "user")
              if (!message) return
              if (${JSON.stringify(smokeAction)} === "branch") await window.yake.branchSession(message.id)
              else await window.yake.revertMessage(message.id)
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 900))
          }
          if (process.env.YAKE_SMOKE_SETTINGS) {
            await window.webContents.executeJavaScript(
              `document.querySelector('.desk-settings, .case-settings, .bp-rail-item[title="设置"]')?.click()`,
            )
            await new Promise((resolve) => setTimeout(resolve, 400))
            const tab = process.env.YAKE_SMOKE_SETTINGS_TAB
            if (tab) {
              await window.webContents.executeJavaScript(
                `document.querySelector('.settings-nav-item[data-section=${JSON.stringify(tab)}]')?.click()`,
              )
              await new Promise((resolve) => setTimeout(resolve, 300))
            }
          }
          const smokeView = process.env.YAKE_SMOKE_VIEW
          if (smokeView) {
            await window.webContents.executeJavaScript(`(() => {
              const select = document.querySelector(".settings-view")
              if (!select) return
              select.value = ${JSON.stringify(smokeView)}
              document.querySelector(".modal-save")?.click()
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 1600))
          }
          const proxyTest = process.env.YAKE_SMOKE_PROXY_TEST
          if (proxyTest) {
            await window.webContents.executeJavaScript(`(() => {
              const input = document.querySelector(".proxy-input")
              if (!input) return
              input.value = ${JSON.stringify(proxyTest)}
              document.querySelector(".proxy-test")?.click()
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 4500))
          }
          if (process.env.YAKE_SMOKE_DEBUG) {
            const metrics = await window.webContents.executeJavaScript(`(() => {
              const body = document.querySelector(".desk-body")
              return {
                w: window.innerWidth,
                h: window.innerHeight,
                dpr: window.devicePixelRatio,
                body: body ? getComputedStyle(body).gridTemplateColumns : null,
                left: body ? getComputedStyle(body).getPropertyValue("--dw-left") : null,
                bootError: document.getElementById("boot-error")?.textContent ?? null,
                text: document.body.innerText.slice(0, 120),
                shell: document.querySelector(".desk-shell")
                  ? getComputedStyle(document.querySelector(".desk-shell")).opacity
                  : null,
              }
            })()`)
            console.log("[smoke] metrics", JSON.stringify(metrics))
          }
          const image = await window.webContents.capturePage()
          const output = process.env.YAKE_SMOKE_OUT || "/tmp/yake-smoke.png"
          await writeFile(output, image.toPNG())
          console.log(`[smoke] screenshot: ${output}`)
        } catch (error) {
          console.error("[smoke] capture failed:", error)
        }
        app.quit()
      }, 1500)
    })
  }
}

app.whenReady().then(start).catch((error) => {
  dialog.showErrorBox("Yake 启动失败", error instanceof Error ? error.message : String(error))
  app.quit()
})

app.on("before-quit", () => {
  void container?.flush()
  void container?.dispose()
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) void start()
})
