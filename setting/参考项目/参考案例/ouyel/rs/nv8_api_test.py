import json
from pathlib import Path

from curl_cffi import requests

import 其他.训练与测试案例.瑞数.ouyel.rs.run_once as run_once

HERE = Path(__file__).resolve().parent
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

run_once.fetch_challenge()
s = run_once.solve()
print("P", len(s.get("provisional") or ""), len(s.get("final") or ""))

UA = s["ua"]
cookies = {}
for part in s["seed"].split("; "):
    k, v = part.split("=", 1)
    cookies[k] = v
p = s.get("provisional") or s.get("final")
if p:
    k, v = p.split("=", 1)
    cookies[k] = v
if s.get("enable"):
    k, v = s["enable"].split("=", 1)
    cookies[k] = v

for imp in ("edge101", "edge", "firefox"):
    sess = requests.Session(impersonate=imp)
    sess.headers.update({
        "user-agent": UA,
        "accept": "application/json, text/plain, */*",
        "accept-language": "zh-CN,zh;q=0.9",
        "content-type": "application/x-www-form-urlencoded",
        "origin": "https://www.ouyeel.com",
        "referer": s["url"],
    })
    for page in (0, 1):
        CRITERIA["pageIndex"] = page
        r = sess.post(API, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))},
                      cookies=cookies, timeout=40)
        text = r.content.decode("utf-8", "ignore")
        try:
            data = json.loads(text); items = json.loads(data.get("resultList") or "[]")
            print(imp, page, r.status_code, "count", data.get("count"), "items", len(items),
                  "first", (items[0].get("productName") if items else None))
        except Exception:
            print(imp, page, r.status_code, "len", len(text), "raw", text[:50].replace("\n", " "))
