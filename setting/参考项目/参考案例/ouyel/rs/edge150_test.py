import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urljoin

from curl_cffi import requests

HERE = Path(__file__).resolve().parent
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0"
)
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
API = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"
HEADERS = {
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
    "sec-ch-ua": '"Microsoft Edge";v="150", "Chromium";v="150", "Not?A_Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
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


def solve():
    p = subprocess.run(["node", "--experimental-vm-modules", str(HERE / "solve_edge150.mjs")],
                       cwd=HERE, text=True, capture_output=True, timeout=120)
    print("solve", p.returncode, p.stdout.strip(), p.stderr.strip()[-200:])
    return json.loads((HERE / "solved_edge150.json").read_text(encoding="utf-8"))


def test(s):
    cookies = {}
    for part in s["seed"].split("; "):
        k, v = part.split("=", 1)
        cookies[k] = v
    for key in ("provisional", "final", "enable"):
        if s.get(key):
            k, v = s[key].split("=", 1)
            cookies[k] = v
    print("cookies", {k: len(v) for k, v in cookies.items()})
    for imp in ("chrome150", "chrome152"):
        sess = requests.Session(impersonate=imp)
        sess.headers.update(HEADERS)
        r = sess.get(PAGE, cookies=cookies, allow_redirects=False, timeout=40)
        print(imp, "page", r.status_code, len(r.content))
        sess.headers.update({
            "accept": "application/json, text/plain, */*",
            "content-type": "application/x-www-form-urlencoded",
            "origin": "https://www.ouyeel.com",
            "referer": PAGE,
        })
        CRITERIA["pageIndex"] = 0
        resp = sess.post(API, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))},
                         cookies=cookies, timeout=40)
        text = resp.content.decode("utf-8", "ignore")
        try:
            data = json.loads(text); items = json.loads(data.get("resultList") or "[]")
            print(imp, "api", resp.status_code, "count", data.get("count"), "items", len(items),
                  "first", (items[0].get("productName") if items else None))
        except Exception:
            print(imp, "api", resp.status_code, "len", len(text), text[:60].replace("\n", " "))


if __name__ == "__main__":
    fetch()
    test(solve())
