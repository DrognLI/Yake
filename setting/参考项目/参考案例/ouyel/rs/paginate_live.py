import json
from pathlib import Path

from curl_cffi import requests

HERE = Path("/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs")
live = json.loads((HERE / "session-live.json").read_text(encoding="utf-8"))
tok = json.loads((HERE / "token.json").read_text(encoding="utf-8"))
API = tok["api"]
SIGNED = tok["signed"]

CRITERIA = {
    "pageSize": 50, "industryComponent": None, "channel": None, "productType": None,
    "sort": None, "warehouseCode": None, "key_search": None, "is_central": None,
    "searchField": None, "companyCode": None, "inquiryCategory": None,
    "inquirySpec": None, "provider": None, "shopCode": "SCDPT37420601",
    "packCodes": None, "steelFactory": None, "resourceIds": None,
    "providerCode": None, "jsonParam": {"keywordAnalyseResult": None},
    "excludeShowSoldOut": None, "pageIndex": 0, "maxPage": 50,
}


def run(label, ua, impersonate):
    sess = requests.Session(impersonate=impersonate)
    sess.headers.update({
        "user-agent": ua,
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9",
    })
    r = sess.get(live["url"], cookies=live["cookies"], allow_redirects=False, timeout=40)
    body = r.content.decode("utf-8", "ignore")
    print(label, "page", r.status_code, len(body))
    sess.headers.update({
        "accept": "application/json, text/plain, */*",
        "content-type": "application/x-www-form-urlencoded",
        "origin": "https://www.ouyeel.com",
        "referer": live["url"],
    })
    for page in (0, 1, 2):
        CRITERIA["pageIndex"] = page
        resp = sess.post(SIGNED, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))}, timeout=40)
        text = resp.content.decode("utf-8", "ignore")
        try:
            data = json.loads(text)
            items = json.loads(data.get("resultList") or "[]")
            print("  ", label, page, resp.status_code, "count", data.get("count"), "items", len(items),
                  "first", (items[0].get("productName") if items else None))
        except Exception:
            print("  ", label, page, resp.status_code, "len", len(text), "raw", text[:60].replace("\n", " "))


run("firefox", live["ua"], "firefox")
run("edge", tok.get("ua") or live["ua"], "edge101")
