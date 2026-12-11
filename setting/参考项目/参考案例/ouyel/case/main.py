import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urljoin

from scrapling.fetchers import Fetcher

BASE = Path(__file__).resolve().parent
SIGN = BASE / "sign"
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"
API = "https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36"
PAGE_HEADERS = {
    "user-agent": UA,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "zh-CN,zh;q=0.9",
}
API_HEADERS = {
    **PAGE_HEADERS,
    "accept": "application/json, text/plain, */*",
    "content-type": "application/x-www-form-urlencoded",
    "origin": "https://www.ouyeel.com",
    "referer": PAGE,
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
pages = 5


def get_cookie():
    response = Fetcher.get(PAGE, headers=PAGE_HEADERS, impersonate="chrome150",
                           timeout=40, allow_redirects=False)
    html = response.body.decode("utf-8", "ignore")
    seed = response.headers.get("set-cookie", "").split(";")[0]
    src = re.search(r'<script[^>]+src="([^"]+)"', html).group(1)
    auto = Fetcher.get(
        urljoin(PAGE, src),
        headers={**PAGE_HEADERS, "accept": "*/*", "referer": PAGE, "cookie": seed},
        impersonate="chrome150", timeout=40,
    ).body.decode("utf-8", "ignore")
    (SIGN / "challenge.html").write_text(html, encoding="utf-8")
    (SIGN / "auto.js").write_text(auto, encoding="utf-8")
    p_value = subprocess.run(["node", str(SIGN / "solve.js")], capture_output=True,
                             text=True, check=True).stdout.strip()
    seed_name, seed_value = seed.split("=", 1)
    return {seed_name: seed_value, "T0k1m0u5AfREP": p_value}


for page in range(pages):
    cookies = get_cookie()
    CRITERIA["pageIndex"] = page
    response = Fetcher.post(
        API,
        data={"criteriaJson": json.dumps(CRITERIA, separators=(",", ":"))},
        headers=API_HEADERS, cookies=cookies, impersonate="chrome150", timeout=40,
    )
    print(response.body.decode("utf-8", "ignore"))
