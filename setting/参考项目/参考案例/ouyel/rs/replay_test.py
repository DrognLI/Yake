import json

from curl_cffi import requests

s = json.load(open("solved.json", encoding="utf-8"))
UA = s["ua"]
seed = s["seed"].split("=", 1)
prov = s["provisional"].split("=", 1)
cookies = {seed[0]: seed[1], prov[0]: prov[1], "enable_T0k1m0u5AfRE": "true"}

session = requests.Session(impersonate="edge101")
session.headers.update({
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
})

r = session.get(s["url"], cookies=cookies, allow_redirects=False, timeout=40)
body = r.content.decode("utf-8", "ignore")
print("page", r.status_code, "len", len(body), "set-cookie", r.headers.get("set-cookie"))
print("title?", "搜全站" in body or "欧冶" in body, body[:80].replace("\n", " "))
print("jar", session.cookies.get_dict())

criteria = {
    "pageSize": 50, "industryComponent": None, "channel": None, "productType": None,
    "sort": None, "warehouseCode": None, "key_search": None, "is_central": None,
    "searchField": None, "companyCode": None, "inquiryCategory": None,
    "inquirySpec": None, "provider": None, "shopCode": "SCDPT37420601",
    "packCodes": None, "steelFactory": None, "resourceIds": None,
    "providerCode": None, "jsonParam": {"keywordAnalyseResult": None},
    "excludeShowSoldOut": None, "pageIndex": 0, "maxPage": 50,
}
api = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"
session.headers.update({
    "accept": "application/json, text/plain, */*",
    "content-type": "application/x-www-form-urlencoded",
    "origin": "https://www.ouyeel.com",
    "referer": s["url"],
})

for page in (0, 1, 2):
    criteria["pageIndex"] = page
    resp = session.post(api, data={"criteriaJson": json.dumps(criteria, separators=(",", ":"))}, timeout=40)
    text = resp.content.decode("utf-8", "ignore")
    try:
        data = json.loads(text)
        items = json.loads(data.get("resultList") or "[]")
        print("page", page, "status", resp.status_code, "count", data.get("count"), "items", len(items),
              "first", (items[0].get("productName") if items else None))
    except Exception:
        print("page", page, "status", resp.status_code, "len", len(text), "raw", text[:100].replace("\n", " "))
