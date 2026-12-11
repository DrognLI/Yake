import json
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0"
)
INIT = r"""
(() => {
  const proto = Document.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'cookie');
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get() { return desc.get.call(document); },
    set(v) {
      try {
        const prev = localStorage.getItem('__ck') || '';
        localStorage.setItem('__ck', prev + String(v) + '\n');
      } catch (e) {}
      return desc.set.call(document, v);
    }
  });
})();
"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    ctx = browser.new_context(
        user_agent=UA,
        locale="zh-CN",
        extra_http_headers={
            "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
            "sec-ch-ua-mobile": "?0",
            "sec-ch-ua-platform": '"Windows"',
        },
    )
    ctx.add_init_script(INIT)
    page = ctx.new_page()
    resp = page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(5000)
    writes = page.evaluate("localStorage.getItem('__ck') || ''")
    cookies = {c["name"]: c["value"] for c in ctx.cookies() if "ouyeel.com" in c["domain"]}
    print("status", resp.status if resp else None, "url", page.url, "title", page.title())
    print("writes", [(len(w), w[:70]) for w in writes.splitlines()])
    print("cookies", {k: len(v) for k, v in cookies.items()})
    (HERE / "chromium-p.json").write_text(json.dumps({
        "ua": UA, "url": PAGE, "writes": writes.splitlines(), "cookies": cookies,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    browser.close()
