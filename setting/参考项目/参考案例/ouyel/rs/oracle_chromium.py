import json
from pathlib import Path

from curl_cffi import requests
from playwright.sync_api import sync_playwright

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0"
)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    ctx = browser.new_context(
        user_agent=UA, locale="zh-CN",
        extra_http_headers={
            "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
            "sec-ch-ua-mobile": "?0",
            "sec-ch-ua-platform": '"Windows"',
        },
    )
    page = ctx.new_page()
    page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(1200)
    cookies = {c["name"]: c["value"] for c in ctx.cookies() if "ouyeel.com" in c["domain"]}
    browser.close()

print("browser cookies", {k: len(v) for k, v in cookies.items()})
headers = {
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
    "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "none",
    "upgrade-insecure-requests": "1",
}
r = requests.get(PAGE, headers=headers, cookies=cookies, impersonate="edge101", timeout=40, allow_redirects=False)
body = r.content.decode("utf-8", "ignore")
print("replay", r.status_code, "len", len(body), "head", body[:80].replace("\n", " "))
