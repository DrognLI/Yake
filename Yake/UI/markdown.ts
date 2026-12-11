// Markdown 渲染 + 代码高亮。只用于助手消息；用户消息保持纯文本。

import DOMPurify from "dompurify"
import hljs from "highlight.js/lib/core"
import bash from "highlight.js/lib/languages/bash"
import c from "highlight.js/lib/languages/c"
import cpp from "highlight.js/lib/languages/cpp"
import css from "highlight.js/lib/languages/css"
import diff from "highlight.js/lib/languages/diff"
import go from "highlight.js/lib/languages/go"
import http from "highlight.js/lib/languages/http"
import ini from "highlight.js/lib/languages/ini"
import java from "highlight.js/lib/languages/java"
import javascript from "highlight.js/lib/languages/javascript"
import json from "highlight.js/lib/languages/json"
import kotlin from "highlight.js/lib/languages/kotlin"
import plaintext from "highlight.js/lib/languages/plaintext"
import python from "highlight.js/lib/languages/python"
import rust from "highlight.js/lib/languages/rust"
import sql from "highlight.js/lib/languages/sql"
import typescript from "highlight.js/lib/languages/typescript"
import xml from "highlight.js/lib/languages/xml"
import yaml from "highlight.js/lib/languages/yaml"
import { marked } from "marked"

hljs.registerLanguage("javascript", javascript)
hljs.registerLanguage("typescript", typescript)
hljs.registerLanguage("python", python)
hljs.registerLanguage("bash", bash)
hljs.registerLanguage("json", json)
hljs.registerLanguage("xml", xml)
hljs.registerLanguage("css", css)
hljs.registerLanguage("sql", sql)
hljs.registerLanguage("yaml", yaml)
hljs.registerLanguage("ini", ini)
hljs.registerLanguage("c", c)
hljs.registerLanguage("cpp", cpp)
hljs.registerLanguage("java", java)
hljs.registerLanguage("kotlin", kotlin)
hljs.registerLanguage("go", go)
hljs.registerLanguage("rust", rust)
hljs.registerLanguage("diff", diff)
hljs.registerLanguage("http", http)
hljs.registerLanguage("plaintext", plaintext)

// 常见别名
hljs.registerLanguage("js", javascript)
hljs.registerLanguage("jsx", javascript)
hljs.registerLanguage("ts", typescript)
hljs.registerLanguage("tsx", typescript)
hljs.registerLanguage("py", python)
hljs.registerLanguage("sh", bash)
hljs.registerLanguage("shell", bash)
hljs.registerLanguage("html", xml)
hljs.registerLanguage("yml", yaml)

marked.setOptions({ gfm: true, breaks: true })

export function renderMarkdown(element: HTMLElement, text: string): void {
  const source = text ?? ""
  if (!source.trim()) {
    element.innerHTML = ""
    return
  }

  const raw = marked.parse(source, { async: false, gfm: true, breaks: true }) as string
  const safe = DOMPurify.sanitize(raw, {
    USE_PROFILES: { html: true },
    FORBID_ATTR: ["style"],
  })
  element.innerHTML = safe

  for (const link of element.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (/^https?:\/\//i.test(link.href)) {
      link.target = "_blank"
      link.rel = "noreferrer"
    }
  }

  for (const block of element.querySelectorAll<HTMLElement>("pre code")) {
    try {
      block.classList.add("hljs")
      hljs.highlightElement(block)
    } catch {
      // 高亮失败时保留原始代码
    }
  }
}
