import json
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
s = json.loads((HERE / "solved.json").read_text(encoding="utf-8"))
UA = s["ua"]
PAGE = s["url"]
seed = s["seed"]
prov = s["provisional"]

cookies = []
for p in (seed, prov):
    k, v = p.split("=", 1)
    cookies.append({"name": k, "value": v, "domain": ".ouyeel.com", "path": "/", "secure": True, "httpOnly": k.endswith("O")})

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
    ctx.add_cookies(cookies)
    page = ctx.new_page()
    resp = page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    body = page.content()
    print("status", resp.status if resp else None, "len", len(body), "title", page.title())
    print("cookies", {c["name"]: len(c["value"]) for c in ctx.cookies()})
    browser.close()
