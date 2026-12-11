import json
from pathlib import Path

from camoufox.sync_api import Camoufox
from curl_cffi import requests

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
API = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"
INIT = r"""
(() => {
  window.__opens = [];
  const orig = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    window.__opens.push([method, String(url)]);
    return orig.apply(this, arguments);
  };
})();
"""

CRITERIA = {
    "pageSize": 50, "industryComponent": None, "channel": None, "productType": None,
    "sort": None, "warehouseCode": None, "key_search": None, "is_central": None,
    "searchField": None, "companyCode": None, "inquiryCategory": None,
    "inquirySpec": None, "provider": None, "shopCode": "SCDPT37420601",
    "packCodes": None, "steelFactory": None, "resourceIds": None,
    "providerCode": None, "jsonParam": {"keywordAnalyseResult": None},
    "excludeShowSoldOut": None, "pageIndex": 0, "maxPage": 50,
}

with Camoufox(headless=True, geoip=False) as browser:
    page = browser.new_page()
    page.add_init_script(INIT)
    page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(8000)
    ua = page.evaluate("navigator.userAgent")
    page.evaluate(f"(() => {{ const x = new XMLHttpRequest(); x.open('POST', {json.dumps(API)}); }})()")
    opens = page.evaluate("window.__opens")
    cookies = {c["name"]: c["value"] for c in browser.contexts[0].cookies() if "ouyeel.com" in c["domain"]}

print("ua", ua)
print("cookies", {k: len(v) for k, v in cookies.items()})
print("opens", opens)
signed = next((u for m, u in opens if "queryCommodityResult" in u), None)
print("signed", signed)
if not signed:
    raise SystemExit(1)

sess = requests.Session(impersonate="firefox")
sess.headers.update({
    "user-agent": ua,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
})
r = sess.get(PAGE, cookies=cookies, allow_redirects=False, timeout=40)
print("page", r.status_code, len(r.content))
sess.headers.update({
    "accept": "application/json, text/plain, */*",
    "content-type": "application/x-www-form-urlencoded",
    "origin": "https://www.ouyeel.com",
    "referer": PAGE,
})
for p in (0, 1, 2):
    CRITERIA["pageIndex"] = p
    resp = sess.post(signed, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))}, timeout=40)
    text = resp.content.decode("utf-8", "ignore")
    try:
        data = json.loads(text)
        items = json.loads(data.get("resultList") or "[]")
        print("page", p, resp.status_code, "count", data.get("count"), "items", len(items),
              "first", (items[0].get("productName") if items else None))
    except Exception:
        print("page", p, resp.status_code, "len", len(text), "raw", text[:80].replace("\n", " "))
