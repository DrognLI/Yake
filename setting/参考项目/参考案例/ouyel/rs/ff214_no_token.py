import json
import time
from pathlib import Path

from camoufox.sync_api import Camoufox
from curl_cffi import requests

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
API = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"
CRITERIA = {
    "pageSize": 50, "industryComponent": None, "channel": None, "productType": None,
    "sort": None, "warehouseCode": None, "key_search": None, "is_central": None,
    "searchField": None, "companyCode": None, "inquiryCategory": None,
    "inquirySpec": None, "provider": None, "shopCode": "SCDPT37420601",
    "packCodes": None, "steelFactory": None, "resourceIds": None,
    "providerCode": None, "jsonParam": {"keywordAnalyseResult": None},
    "excludeShowSoldOut": None, "pageIndex": 0, "maxPage": 50,
}

got = {}
with Camoufox(headless=True, geoip=False) as browser:
    page = browser.new_page()

    def on_req(req):
        if req.resource_type == "document" and req.url.startswith(PAGE.split("?")[0]):
            ck = req.headers.get("cookie", "")
            p = [x for x in ck.split("; ") if x.startswith("T0k1m0u5AfREP=")]
            if p and "cookie" not in got:
                got["cookie"] = ck
                got["p"] = p[0].split("=", 1)[1]
                print("captured P", len(got["p"]))

    page.on("request", on_req)
    page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
    page.wait_for_timeout(12000)
    got["ua"] = page.evaluate("navigator.userAgent")

cookies = {}
for part in got["cookie"].split("; "):
    k, v = part.split("=", 1)
    cookies[k] = v

sess = requests.Session(impersonate="firefox")
sess.headers.update({
    "user-agent": got["ua"],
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
    resp = sess.post(API, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))}, cookies=cookies, timeout=40)
    text = resp.content.decode("utf-8", "ignore")
    try:
        data = json.loads(text); items = json.loads(data.get("resultList") or "[]")
        print("page", p, resp.status_code, "count", data.get("count"), "items", len(items),
              "first", (items[0].get("productName") if items else None))
    except Exception:
        print("page", p, resp.status_code, "len", len(text), "raw", text[:60].replace("\n", " "))
