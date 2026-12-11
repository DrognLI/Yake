import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urljoin

from curl_cffi import requests

HERE = Path(__file__).resolve().parent
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
API = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36"
HEADERS = {
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
}
CRITERIA = {
    "pageSize": 50, "industryComponent": None, "channel": None, "productType": None,
    "sort": None, "warehouseCode": None, "key_search": None, "is_central": None,
    "searchField": None, "companyCode": None, "inquiryCategory": None,
    "inquirySpec": None, "provider": None, "shopCode": "SCDPT37420601",
    "packCodes": None, "steelFactory": None, "resourceIds": None,
    "providerCode": None, "jsonParam": {"keywordAnalyseResult": None},
    "excludeShowSoldOut": None, "pageIndex": 0, "maxPage": 50,
}


def new_cookie():
    r = requests.get(PAGE, headers=HEADERS, impersonate="chrome150", timeout=40, allow_redirects=False)
    body = r.content.decode("utf-8", "ignore")
    seed = r.headers.get("set-cookie", "").split(";")[0]
    if r.status_code != 202:
        raise RuntimeError(f"challenge status {r.status_code}")
    (HERE / "challenge.html").write_text(body, encoding="utf-8")
    for src in re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', body):
        url = urljoin(PAGE, src)
        rr = requests.get(url, headers={**HEADERS, "accept": "*/*", "referer": PAGE, "cookie": seed},
                          impersonate="chrome150", timeout=40)
        (HERE / ("rs-" + url.rsplit("/", 1)[-1])).write_bytes(rr.content)
    p = subprocess.run(["node", "minimal_solve.js"], cwd=HERE, text=True, capture_output=True, timeout=120)
    data = json.loads(p.stdout.strip().splitlines()[-1])
    m = re.search(r"T0k1m0u5AfREP=([^;]+)", data["cookie"])
    if not m:
        raise RuntimeError("no P cookie")
    name, value = seed.split("=", 1)
    return {name: value, "T0k1m0u5AfREP": m.group(1)}


def main():
    session = requests.Session(impersonate="chrome150")
    session.headers.update(HEADERS)
    session.headers.update({
        "accept": "application/json, text/plain, */*",
        "content-type": "application/x-www-form-urlencoded",
        "origin": "https://www.ouyeel.com",
        "referer": PAGE,
    })
    for page in range(5):
        cookies = new_cookie()
        CRITERIA["pageIndex"] = page
        r = session.post(API, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))},
                         cookies=cookies, timeout=40)
        text = r.content.decode("utf-8", "ignore")
        try:
            data = json.loads(text)
            items = json.loads(data.get("resultList") or "[]")
            print("page", page, r.status_code, "count", data.get("count"), "items", len(items),
                  "first", (items[0].get("productName") if items else None), "P", len(cookies["T0k1m0u5AfREP"]))
        except Exception:
            print("page", page, r.status_code, "len", len(text), text[:60].replace("\n", " "), "P", len(cookies["T0k1m0u5AfREP"]))


if __name__ == "__main__":
    main()
