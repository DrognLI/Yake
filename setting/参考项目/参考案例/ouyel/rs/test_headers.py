import json
import subprocess
from pathlib import Path

from curl_cffi import requests

HERE = Path(__file__).resolve().parent
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0"
)
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"

BASE = {
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
}
CH = {
    "sec-ch-ua": '"Microsoft Edge";v="154", "Chromium";v="154", "Not?A_Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
}

s = json.loads((HERE / "solved.json").read_text(encoding="utf-8"))
seed = s["seed"]
prov = s["provisional"]
final = s["final"]

def ck(*pairs):
    d = {}
    for p in pairs:
        if p:
            k, v = p.split("=", 1)
            d[k] = v
    return d

variants = [
    ("prov base", {**BASE}, ck(seed, prov)),
    ("prov same-origin", {**BASE, **CH, "referer": PAGE, "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin"}, ck(seed, prov)),
    ("prov ch none", {**BASE, **CH, "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "none"}, ck(seed, prov)),
    ("final same-origin", {**BASE, **CH, "referer": PAGE, "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin"}, ck(seed, final)),
    ("prov raw", {**BASE, **CH, "referer": PAGE, "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin"}, None),
]

for name, headers, cookies in variants:
    session = requests.Session(impersonate="edge101")
    session.headers.update(headers)
    if cookies is None:
        raw = f"{seed}; {prov}"
        session.headers["cookie"] = raw
        r = session.get(PAGE, allow_redirects=False, timeout=40)
    else:
        r = session.get(PAGE, cookies=cookies, allow_redirects=False, timeout=40)
    body = r.content.decode("utf-8", "ignore")
    print(name, r.status_code, len(body), body[:40].replace("\n", " "))
