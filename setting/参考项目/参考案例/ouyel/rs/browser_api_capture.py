import json
from pathlib import Path

from camoufox.sync_api import Camoufox
from curl_cffi import requests

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
captured = {}

with Camoufox(headless=True, geoip=False) as browser:
    page = browser.new_page()

    def on_req(req):
        if "queryCommodityResult" in req.url and "url" not in captured:
            captured["url"] = req.url
            captured["method"] = req.method
            captured["post"] = req.post_data
            captured["headers"] = dict(req.headers)

    page.on("request", on_req)
    page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(12000)
    ua = page.evaluate("navigator.userAgent")
    cookies = {c["name"]: c["value"] for c in browser.contexts[0].cookies() if "ouyeel.com" in c["domain"]}

print("ua", ua)
print("cookies", {k: len(v) for k, v in cookies.items()})
print("captured", {k: (str(v)[:100] if k != "headers" else list(v)) for k, v in captured.items()})
if not captured.get("url"):
    raise SystemExit("no api request")

(HERE / "browser-api.json").write_text(json.dumps({
    "url": captured["url"], "post": captured.get("post"), "ua": ua, "cookies": cookies,
}, ensure_ascii=False, indent=2), encoding="utf-8")

sess = requests.Session(impersonate="firefox")
sess.headers.update({
    "user-agent": ua,
    "accept": "application/json, text/plain, */*",
    "accept-language": "zh-CN,zh;q=0.9",
    "content-type": "application/x-www-form-urlencoded",
    "origin": "https://www.ouyeel.com",
    "referer": PAGE,
})
post = captured["post"]
for label, data in (("exact", post),):
    r = sess.post(captured["url"], data=data, cookies=cookies, timeout=40)
    text = r.content.decode("utf-8", "ignore")
    try:
        j = json.loads(text); items = json.loads(j.get("resultList") or "[]")
        print(label, r.status_code, "count", j.get("count"), "items", len(items))
    except Exception:
        print(label, r.status_code, "len", len(text), "raw", text[:100].replace("\n", " "))

if post:
    crit = json.loads(post.split("criteriaJson=", 1)[1]) if "criteriaJson=" in post else None
    if crit:
        for p in (1, 2):
            crit["pageIndex"] = p
            r = sess.post(captured["url"], data={"criteriaJson": json.dumps(crit, separators=(",", ":"))}, cookies=cookies, timeout=40)
            text = r.content.decode("utf-8", "ignore")
            try:
                j = json.loads(text); items = json.loads(j.get("resultList") or "[]")
                print("page", p, r.status_code, "count", j.get("count"), "items", len(items),
                      "first", (items[0].get("productName") if items else None))
            except Exception:
                print("page", p, r.status_code, "len", len(text), "raw", text[:80].replace("\n", " "))
