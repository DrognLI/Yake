import json
import subprocess
from pathlib import Path

from scrapling.fetchers import Fetcher

BASE = Path(__file__).resolve().parent
session = json.loads((BASE / "session.json").read_text(encoding="utf-8"))

url = "https://api.m.jd.com/"
function_id = "pc_home_feed"
headers = {
    "accept": "application/json, text/plain, */*",
    "accept-language": "en-US,en;q=0.9",
    "origin": "https://www.jd.com",
    "referer": "https://www.jd.com/",
    "x-referer-page": "https://www.jd.com/",
    "x-rp-client": "h5_2.2.0",
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0",
}


def get_h5st(params):
    payload = {"params": params, "functionId": function_id, "env": {"fp": session["fp"], "ua": headers["user-agent"]}}
    command = ["node", str(BASE / "sign" / "index.js"), json.dumps(payload, ensure_ascii=False)]
    return json.loads(subprocess.run(command, capture_output=True, text=True, check=True).stdout)


for page in range(5, 8):
    params = {"page": page, "pagesize": 25, "area": "", "source": "pc-home", "kuangjia": 1, "notJsonp": True}
    signed = get_h5st(params)
    query = {
        "appid": "www-jd-com", "client": "pc", "clientVersion": "1.0.0",
        "t": str(signed["t"]), "uuid": session["uuid"],
        "body": json.dumps(params, separators=(",", ":")), "functionId": function_id,
        "h5st": signed["h5st"], "x-api-eid-token": "", "loginType": "3",
    }
    response = Fetcher.get(url, params=query, headers=headers, cookies=session["cookie"],
                           impersonate=["firefox", "chrome", "safari"], timeout=20)
    print(response.body.decode("utf-8", "ignore"))
