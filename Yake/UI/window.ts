// 主进程窗口：只负责创建 BrowserWindow 与加载 UI 入口。

import { BrowserWindow, shell } from "electron"
import path from "node:path"

export function createWindow(appDir: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: "#0b0d12",
    title: "Yake",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(appDir, "UI", "bridge.bundle.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  const isExternal = (url: string) => /^https?:\/\//i.test(url)

  // Markdown 里的链接交给系统浏览器，窗口本身不导航。
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternal(url)) void shell.openExternal(url)
    return { action: "deny" }
  })
  window.webContents.on("will-navigate", (event, url) => {
    if (url === window.webContents.getURL()) return
    event.preventDefault()
    if (isExternal(url)) void shell.openExternal(url)
  })

  window.once("ready-to-show", () => window.show())
  void window.loadFile(path.join(appDir, "UI", "index.html"))
  return window
}
