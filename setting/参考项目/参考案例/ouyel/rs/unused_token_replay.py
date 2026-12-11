import json
from pathlib import Path

from camoufox.sync_api import Camoufox
from curl_cffi import requests

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
captured = {}

with Camoufox(headless=True, geoip=False) as browser:
    page = browser.new_page()

    def handler(route):
        req = route.request
        if "queryCommodityResult" in req.url and "url" not in captured:
            captured["url"] = req.url
            captured["post"] = req.post_data
            captured["headers"] = dict(req.headers)
            print("intercepted", req.url[:100])
        route.abort()

    page.route("**/queryCommodityResult*", handler)
    page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(12000)
    ua = page.evaluate("navigator.userAgent")
    cookies = {c["name"]: c["value"] for c in browser.contexts[0].cookies() if "ouyeel.com" in c["domain"]}

print("ua", ua)
print("cookies", {k: len(v) for k, v in cookies.items()})
if not captured.get("url"):
    raise SystemExit("no api intercepted")

headers = {k: v for k, v in captured["headers"].items() if k.lower() != "cookie"}
for imp in ("firefox", "firefox155"):
    sess = requests.Session(impersonate=imp)
    sess.headers.update(headers)
    r = sess.post(captured["url"], data=captured["post"], cookies=cookies, timeout=40)
    text = r.content.decode("utf-8", "ignore")
    try:
        j = json.loads(text); items = json.loads(j.get("resultList") or "[]")
        print(imp, r.status_code, "count", j.get("count"), "items", len(items),
              "first", (items[0].get("productName") if items else None))
    except Exception:
        print(imp, r.status_code, "len", len(text), "raw", text[:60].replace("\n", " "))
