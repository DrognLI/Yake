// 启动错误兜底：渲染进程模块加载/初始化失败时，把错误直接显示在页面上。

function showError(text: string): void {
  const pre = document.createElement("pre")
  pre.id = "boot-error"
  pre.textContent = `[Yake 启动错误]\n${text}`
  pre.style.cssText =
    "position:fixed;inset:20px;z-index:9999;margin:0;padding:16px;overflow:auto;background:#1f2124;color:#ffb3ad;font:12px/1.6 monospace;white-space:pre-wrap;border-radius:8px"
  document.body.append(pre)
}

window.addEventListener("error", (event) => {
  showError(event.error?.stack ?? event.message ?? "unknown error")
})

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason
  showError(reason instanceof Error ? reason.stack ?? reason.message : String(reason))
})
