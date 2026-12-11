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


def fetch():
    r = requests.get(PAGE, headers=HEADERS, impersonate="chrome150", timeout=40, allow_redirects=False)
    body = r.content.decode("utf-8", "ignore")
    sc = r.headers.get("set-cookie", "")
    print("challenge", r.status_code, len(body), sc[:70])
    (HERE / "challenge.html").write_text(body, encoding="utf-8")
    (HERE / "challenge-meta.json").write_text(json.dumps(
        {"url": PAGE, "status": r.status_code, "headers": {"set-cookie": sc}, "ua": UA},
        ensure_ascii=False, indent=2), encoding="utf-8")
    seed = sc.split(";")[0]
    for src in re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', body):
        url = urljoin(PAGE, src)
        rr = requests.get(url, headers={**HEADERS, "accept": "*/*", "referer": PAGE, "cookie": seed},
                          impersonate="chrome150", timeout=40)
        (HERE / ("rs-" + url.rsplit("/", 1)[-1])).write_bytes(rr.content)
        print("script", rr.status_code, len(rr.content))
    return seed


def solve():
    p = subprocess.run(["node", "minimal_solve.js"], cwd=HERE, text=True, capture_output=True, timeout=120)
    print("minimal", p.returncode, p.stdout.strip()[:120], p.stderr.strip()[-200:])
    data = json.loads(p.stdout.strip().splitlines()[-1])
    m = re.search(r"T0k1m0u5AfREP=([^;]+)", data["cookie"])
    return m.group(1) if m else None


def test(seed, p_value):
    cookies = {}
    name, value = seed.split("=", 1)
    cookies[name] = value
    cookies["T0k1m0u5AfREP"] = p_value
    print("P len", len(p_value))
    sess = requests.Session(impersonate="chrome150")
    sess.headers.update(HEADERS)
    r = sess.get(PAGE, cookies=cookies, allow_redirects=False, timeout=40)
    print("page", r.status_code, len(r.content))
    sess.headers.update({
        "accept": "application/json, text/plain, */*",
        "content-type": "application/x-www-form-urlencoded",
        "origin": "https://www.ouyeel.com",
        "referer": PAGE,
    })
    for page in (0, 1):
        CRITERIA["pageIndex"] = page
        resp = sess.post(API, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))},
                         cookies=cookies, timeout=40)
        text = resp.content.decode("utf-8", "ignore")
        try:
            data = json.loads(text); items = json.loads(data.get("resultList") or "[]")
            print("api", page, resp.status_code, "count", data.get("count"), "items", len(items),
                  "first", (items[0].get("productName") if items else None))
        except Exception:
            print("api", page, resp.status_code, "len", len(text), text[:60].replace("\n", " "))


if __name__ == "__main__":
    seed = fetch()
    p_value = solve()
    if p_value:
        test(seed, p_value)
