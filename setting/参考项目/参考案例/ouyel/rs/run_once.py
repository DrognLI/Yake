import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urljoin

from curl_cffi import requests

HERE = Path(__file__).resolve().parent
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0"
)
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
API = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"

HEADERS = {
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
    "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "sec-fetch-dest": "document",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "none",
    "upgrade-insecure-requests": "1",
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


def fetch_challenge() -> dict:
    r = requests.get(PAGE, headers=HEADERS, impersonate="edge101", timeout=40, allow_redirects=False)
    body = r.content.decode("utf-8", "ignore")
    set_cookie = r.headers.get("set-cookie", "")
    print("challenge", r.status_code, "len", len(body), "cookie", set_cookie[:80])
    (HERE / "challenge.html").write_text(body, encoding="utf-8")
    meta = {"url": PAGE, "status": r.status_code, "headers": {"set-cookie": set_cookie}, "ua": UA}
    (HERE / "challenge-meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    seed = set_cookie.split(";")[0]
    for src in re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', body):
        url = urljoin(PAGE, src)
        rr = requests.get(url, headers={**HEADERS, "accept": "*/*", "referer": PAGE, "cookie": seed},
                          impersonate="edge101", timeout=40)
        name = url.rsplit("/", 1)[-1]
        (HERE / ("rs-" + name)).write_bytes(rr.content)
        print("script", rr.status_code, len(rr.content), name)
    return meta


def solve() -> dict:
    solver = os.environ.get("SOLVER", "solve.mjs")
    p = subprocess.run(["node", "--experimental-vm-modules", str(HERE / solver)],
                       cwd=HERE, text=True, capture_output=True, timeout=120)
    print("solve", p.returncode, p.stdout.strip(), p.stderr.strip()[-300:])
    return json.loads((HERE / "solved.json").read_text(encoding="utf-8"))


def make_cookies(s: dict, variant: str) -> dict:
    out = {}
    for part in s["seed"].split("; "):
        k, v = part.split("=", 1)
        out[k] = v
    if variant in ("prov", "prov_enable") and s.get("provisional"):
        k, v = s["provisional"].split("=", 1)
        out[k] = v
    if variant in ("final", "final_enable") and s.get("final"):
        k, v = s["final"].split("=", 1)
        out[k] = v
    if variant.endswith("_enable") and s.get("enable"):
        k, v = s["enable"].split("=", 1)
        out[k] = v
    return out


def try_replay(s: dict, variant: str, impersonate: str = "edge101") -> bool:
    session = requests.Session(impersonate=impersonate)
    session.headers.update(HEADERS)
    r = session.get(PAGE, cookies=make_cookies(s, variant), allow_redirects=False, timeout=40)
    body = r.content.decode("utf-8", "ignore")
    ok = r.status_code == 200 and len(body) > 1000
    print("replay", variant, impersonate, "page", r.status_code, "len", len(body), "ok", ok)
    if not ok:
        return False
    session.headers.update({
        "accept": "application/json, text/plain, */*",
        "content-type": "application/x-www-form-urlencoded",
        "origin": "https://www.ouyeel.com",
        "referer": PAGE,
    })
    for page in (0, 1, 2):
        CRITERIA["pageIndex"] = page
        resp = session.post(API, data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))}, timeout=40)
        text = resp.content.decode("utf-8", "ignore")
        try:
            data = json.loads(text)
            items = json.loads(data.get("resultList") or "[]")
            print("  page", page, resp.status_code, "count", data.get("count"), "items", len(items),
                  "first", (items[0].get("productName") if items else None))
        except Exception:
            print("  page", page, resp.status_code, "len", len(text), "raw", text[:80].replace("\n", " "))
    return True


if __name__ == "__main__":
    fetch_challenge()
    s = solve()
    for variant in ("prov", "final"):
        for imp in ("edge", "edge101", "edge99", "chrome150", "chrome152"):
            if try_replay(s, variant, imp):
                raise SystemExit(0)
