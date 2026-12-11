import json
from pathlib import Path
from urllib.parse import parse_qs

from curl_cffi import requests

HERE = Path(__file__).resolve().parent
live = json.loads((HERE / "session-live.json").read_text(encoding="utf-8"))
tok = json.loads((HERE / "tokens.json").read_text(encoding="utf-8"))

CRITERIA = {
    "pageSize": 50, "industryComponent": None, "channel": None, "productType": None,
    "sort": None, "warehouseCode": None, "key_search": None, "is_central": None,
    "searchField": None, "companyCode": None, "inquiryCategory": None,
    "inquirySpec": None, "provider": None, "shopCode": "SCDPT37420601",
    "packCodes": None, "steelFactory": None, "resourceIds": None,
    "providerCode": None, "jsonParam": {"keywordAnalyseResult": None},
    "excludeShowSoldOut": None, "pageIndex": 0, "maxPage": 50,
}

sess = requests.Session(impersonate="firefox")
sess.headers.update({
    "user-agent": tok["ua"],
    "accept": "application/json, text/plain, */*",
    "accept-language": "zh-CN,zh;q=0.9",
    "content-type": "application/x-www-form-urlencoded",
    "origin": "https://www.ouyeel.com",
    "referer": live["url"],
})

for i, signed in enumerate(tok["tokens"][:8]):
    CRITERIA["pageIndex"] = i
    r = sess.post(signed, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))},
                  cookies=live["cookies"], timeout=40)
    text = r.content.decode("utf-8", "ignore")
    try:
        data = json.loads(text); items = json.loads(data.get("resultList") or "[]")
        print("page", i, r.status_code, "count", data.get("count"), "items", len(items),
              "first", (items[0].get("productName") if items else None))
    except Exception:
        print("page", i, r.status_code, "len", len(text), "raw", text[:50].replace("\n", " "))
