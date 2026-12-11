import json
from pathlib import Path

from curl_cffi import requests

import 其他.训练与测试案例.瑞数.ouyel.rs.run_once as run_once

HERE = Path(__file__).resolve().parent
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0"

run_once.fetch_challenge()
s = run_once.solve()

base = {}
for part in s["seed"].split("; "):
    k, v = part.split("=", 1)
    base[k] = v
for key in ("provisional", "final", "enable"):
    if s.get(key):
        k, v = s[key].split("=", 1)
        base[k] = v
print("P", len(base.get("T0k1m0u5AfREP", "")), "cookies", list(base))

variants = {
    "minimal": {},
    "edge-full": {
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
        "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": '"Windows"',
        "sec-fetch-dest": "document",
        "sec-fetch-mode": "navigate",
        "sec-fetch-site": "same-origin",
        "sec-fetch-user": "?1",
        "upgrade-insecure-requests": "1",
        "referer": PAGE,
        "cache-control": "max-age=0",
    },
    "edge-none": {
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9",
        "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": '"Windows"',
        "sec-fetch-dest": "document",
        "sec-fetch-mode": "navigate",
        "sec-fetch-site": "none",
        "upgrade-insecure-requests": "1",
    },
    "ff-full": {
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        "sec-fetch-dest": "document",
        "sec-fetch-mode": "navigate",
        "sec-fetch-site": "same-origin",
        "sec-fetch-user": "?1",
        "upgrade-insecure-requests": "1",
        "referer": PAGE,
    },
}

for name, extra in variants.items():
    for imp in ("edge", "edge101", "chrome150", "chrome152", "firefox"):
        for with_enable in (False, True):
            cookies = dict(base)
            if not with_enable:
                cookies.pop("enable_T0k1m0u5AfRE", None)
            headers = {"user-agent": UA, **extra}
            try:
                r = requests.get(PAGE, headers=headers, cookies=cookies, impersonate=imp,
                                 timeout=30, allow_redirects=False)
                body = r.content.decode("utf-8", "ignore")
                print(f"{name:10s} {imp:10s} enable={with_enable} -> {r.status_code} {len(body)}")
            except Exception as e:
                print(name, imp, "ERR", repr(e)[:80])
