#!/usr/bin/env python3
"""采集一次欧冶瑞数会话（浏览器只在这里用一次）。

产出：
  session.json        # *O/*P/cna/SHGTSESSIONID/staticVersion + UA
  real-page.html      # 过闸后的真实页面
  live-*.js           # 真实页面引用的脚本（瑞数二阶段 + 业务 bundle）

后续 main.py 只读 session.json 和 token_multi.mjs 生成的 token，不再启动浏览器。
瑞数 *P 过期或换会话时，重跑本脚本即可。
"""
import json
import os
import re
from pathlib import Path
from urllib.parse import urljoin

from camoufox.sync_api import Camoufox
from curl_cffi import requests

HERE = Path(__file__).resolve().parent
PAGE = "https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50"


def load_existing() -> dict | None:
    path = HERE / "session.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def fetch_real_page(session: dict) -> tuple[int, str] | None:
    client = requests.Session(impersonate="firefox")
    client.headers.update({
        "user-agent": session["ua"],
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9",
        "referer": session["url"],
    })
    response = client.get(session["url"], cookies=session["cookies"], allow_redirects=False, timeout=40)
    html = response.content.decode("utf-8", "ignore")
    if response.status_code != 200 or len(html) < 1000:
        return None
    for src in re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', html):
        url = urljoin(session["url"], src)
        asset = client.get(url, cookies=session["cookies"], timeout=60)
        (HERE / ("live-" + url.rsplit("/", 1)[-1])).write_bytes(asset.content)
    (HERE / "real-page.html").write_text(html, encoding="utf-8")
    return response.status_code, html


def main() -> int:
    existing = load_existing()
    if existing and fetch_real_page(existing):
        print("已有 session.json 仍然有效，只刷新了 real-page.html")
        return 0

    with Camoufox(headless=True, geoip=False, firefox_user_prefs={"network.proxy.type": 0}) as browser:
        page = browser.new_page()
        page.goto(PAGE, wait_until="domcontentloaded", timeout=90_000)
        page.wait_for_timeout(8_000)
        ua = page.evaluate("navigator.userAgent")
        cookies = {
            c["name"]: c["value"]
            for c in browser.contexts[0].cookies()
            if "ouyeel.com" in c["domain"]
        }

    if "T0k1m0u5AfREP" not in cookies:
        print("没有拿到 *P，可能被风控或页面未加载")
        return 1

    (HERE / "session.json").write_text(
        json.dumps({"url": PAGE, "ua": ua, "cookies": cookies}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    session = requests.Session(impersonate="firefox")
    session.headers.update({
        "user-agent": ua,
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9",
        "referer": PAGE,
    })
    response = session.get(PAGE, cookies=cookies, allow_redirects=False, timeout=40)
    html = response.content.decode("utf-8", "ignore")
    if response.status_code != 200 or len(html) < 1000:
        print("真实页面没有过闸：", response.status_code, len(html))
        return 1
    (HERE / "real-page.html").write_text(html, encoding="utf-8")

    for src in re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', html):
        url = urljoin(PAGE, src)
        asset = session.get(url, cookies=cookies, timeout=60)
        (HERE / ("live-" + url.rsplit("/", 1)[-1])).write_bytes(asset.content)

    print("session.json / real-page.html 已更新")
    print("cookies:", {k: len(v) for k, v in cookies.items()})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
