import json
import re
from pathlib import Path
from urllib.parse import urljoin

from camoufox.sync_api import Camoufox
from curl_cffi import requests

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"

with Camoufox(headless=True, geoip=False) as browser:
    page = browser.new_page()
    page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(8000)
    ua = page.evaluate("navigator.userAgent")
    cookies = {c["name"]: c["value"] for c in browser.contexts[0].cookies() if "ouyeel.com" in c["domain"]}

print("ua", ua)
print("cookies", {k: len(v) for k, v in cookies.items()})
(HERE / "session-live.json").write_text(
    json.dumps({"url": PAGE, "ua": ua, "cookies": cookies}, ensure_ascii=False, indent=2),
    encoding="utf-8",
)

sess = requests.Session(impersonate="firefox")
sess.headers.update({
    "user-agent": ua,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
    "referer": PAGE,
})
r = sess.get(PAGE, cookies=cookies, allow_redirects=False, timeout=40)
html = r.content.decode("utf-8", "ignore")
print("real page", r.status_code, len(html))
(HERE / "real-page-live.html").write_text(html, encoding="utf-8")

for src in re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', html):
    url = urljoin(PAGE, src)
    rr = sess.get(url, cookies=cookies, timeout=60)
    name = "live-" + url.rsplit("/", 1)[-1]
    (HERE / name).write_bytes(rr.content)
    print("script", rr.status_code, len(rr.content), name)
