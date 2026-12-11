# 京东首页 feed 流（pc_home_feed）翻页爬取

## 结论

- 接口：`GET https://api.m.jd.com/?functionId=pc_home_feed`
- 有加密：`h5st`（10 字段，v5.3），由 `sign/js_security_v3_0.1.4.js`（JSVMP 虚拟机）生成
- 交付方式：**Node vm 沙箱执行原版签名 JS + 补环境**，不依赖任何浏览器自动化框架
- 翻页：改 `body` 里的 `page`，每页重新算一次 `h5st`（body 的 SHA256 参与签名）

## 文件结构

```text
case/
├── main.py                        # Scrapling 发请求；顶层脚本，只组装参数
├── session.json                   # 会话（uuid / fp / cookie），来自浏览器抓包
├── sign/
│   ├── index.js                   # 签名入口：vm 里加载签名 JS，调用 ParamsSign.sign
│   ├── env.js                     # 浏览器环境桩（navigator/document/storage/canvas...）
│   └── js_security_v3_0.1.4.js    # 京东原版签名脚本（JSVMP，未改动）
└── README.md
```

## 接口

- method / URL：`GET https://api.m.jd.com/`
- 必要 query 参数：

| 参数 | 说明 |
|---|---|
| `appid` | `www-jd-com` |
| `client` / `clientVersion` | `pc` / `1.0.0` |
| `functionId` | `pc_home_feed` |
| `t` | 13 位毫秒时间戳，**必须等于 h5st 第 7 字段** |
| `uuid` | 浏览器 `__jda` 同值 |
| `body` | 业务参数 JSON 明文 |
| `h5st` | 签名，见下 |
| `x-api-eid-token` | **留空**（关键，见「坑」） |
| `loginType` | `3` |

- 业务 body：

```json
{"page":1,"pagesize":25,"area":"","source":"pc-home","kuangjia":1,"notJsonp":true}
```

- 分页：`page` 从 1 递增；`page=1` 约 30 条，之后每页 25 条左右。实测 3 页全部 `code=0`，每页都有 `feedList` 与 `priceList`。
- 价格位置：`data.priceList[].p`（现价）/ `op`（原价）/ `mp`（市场价），`id` 形如 `J_<sku>`；商品标题在 `data.feedList[].t`。

## 加密 / 签名

- 类型：签名（非对称不可，纯前端计算）
- 文件与位置：`sign/js_security_v3_0.1.4.js`，入口 `window.ParamsSign`
- 输入：

```js
new ParamsSign({appId:'b5216', preRequest:false}).sign({
  appid: 'www-jd-com',
  body: sha256(bodyObj的JSON明文),   // 64 hex
  client: 'pc',
  clientVersion: '1.0.0',
  functionId: 'pc_home_feed',
  t: Date.now(),
})
// -> { h5st, t }
```

- 输出（10 字段，`;` 分隔）：

| # | 长度 | 含义 |
|---|---|---|
| 1 | 17 | `yyyyMMddHHmmssSSS` + 2 位随机 |
| 2 | 16 | fp 指纹（本地生成或注入） |
| 3 | 5 | appId `b5216` |
| 4 | 92 | token `tk06...`（本地）/ `tk03...`（远程） |
| 5 | 64 | SHA256 hash1 |
| 6 | 3 | 版本 `5.3` |
| 7 | 13 | 签名时刻毫秒，= query 的 `t` |
| 8 | 540~820 | base64url 加密的环境数据（**与服务端会话绑定**） |
| 9 | 64 | SHA256 hash2 |
| 10 | 60 | 固定 base64 token |

- key / salt 来源：全在签名 JS 内部（JSVMP 字节码），不落明文；由 `js_security_v3_0.1.4.js` 自带。

### 第 8 字段（环境密文）怎么来的

`__collect` 采集对象（可用 `ParamsSign.settings.beta = true` 打印）包含：

```json
{"sua":"...","pp":{...},"extend":{"bu6":-1,"bu8":0,"bu1":"0.1.4","bu10":17,"bu11":5,"bu15":1},
 "pf":"Win32","random":"...","v":"h5_file_v5.3.6","bu4":"-1",
 "canvas":"...","webglFp":"...","ccn":8,"bu14":"","t":...,"fp":"..."}
```

其中：

- `canvas` / `webglFp` 从 `localStorage` 键 `WQ_gather_cv1` / `WQ_gather_wgl1` 读取（值形如 `{"v":..,"t":..,"e":31536000}`）
- `fp` 从 `localStorage` 键 `WQ_dy2_vk` 读取（结构 `{"5.3":{"e":..,"v":"<fp>","t":..}}`）
- **`pp` 来自 cookie 的 `pwdt_id` / `pin` / `pt_pin`，不是 `navigator.plugins`**

## 会话获取

`session.json` 三个字段：

```json
{
  "uuid": "76161171.xxxxxxxx.xxxx.xxxx.xxxx.1",   // 等于 cookie 里的 __jda
  "fp": "eje7vjjpeeiijip9",                       // 抓包里任一请求 h5st 的第 2 字段
  "cookie": { "__jda": "...", "__jdb": "...", "__jdc": "...", "__jdv": "...",
              "3AB9D23F7A4B3CSS": "...", "3AB9D23F7A4B3C9B": "...",
              "_gia_d": "1", "sdtoken": "..." }
}
```

做法：浏览器打开 `https://www.jd.com/`，F12 抓 `pc_home_feed` 请求，
把其 query 的 `uuid`、`h5st` 第 2 字段、以及请求头 `Cookie` 抄进来即可。
cookie 里的 `sdtoken` / `__jda` 会过期，但有效期很长（实测跨小时可用）。

## 运行

```bash
pip install scrapling
# Scrapling 首次会自动下载 curl_cffi

cd case
python main.py
```

`main.py` 是顶层脚本，只有 1 个签名函数 `get_h5st()`，其余按顺序直读：
读会话 → 循环 3 页 → 算 `h5st` → 发请求 → 原样打印每页 JSON。

要改页数/每页条数，直接改脚本里的 `range(1, 4)` 和 `pagesize`，不提供命令行参数。

单独算一次签名：

```bash
node sign/index.js '{"params":{"page":2,"pagesize":25,"area":"","source":"pc-home","kuangjia":1,"notJsonp":true},"functionId":"pc_home_feed","env":{"fp":"eje7vjjpeeiijip9"}}'
```

## 验证

| 项 | 结果 |
|---|---|
| 纯 curl_cffi 重放原 URL（含原始 h5st） | 403 空 body（TLS 指纹层 + 时效） |
| 纯 curl_cffi 无 h5st | 403 空 body |
| 本地算 h5st + 本地第 8 字段 + 空 eid | **200，`code:0`** |
| page=1/2/3 连续翻页 | **200，`code:0`，feedList 30/30/19，priceList 30/30/18** |
| 真实价格样本 | `J_100277885613` → `p=18.30, op=29.90`；`J_100215...` 等 |

关键交叉验证（把浏览器第 8 字段塞进本地签名）：

| 组合 | 结果 |
|---|---|
| 本地 h5st 全字段 + 空 eid | 200 ✅ |
| 本地 h5st 的 hash + 浏览器第 8 字段 | 200（说明 hash 不覆盖第 8 字段） |
| 浏览器第 8 字段 + 原 eid token | 605 `the request needs to be authenticate` |
| 浏览器原 URL 完整重放（>20 分钟） | 403 |

结论：**第 8 字段必须由本地沙箱生成（与会话 eid 同源才行），而 `x-api-eid-token` 必须留空**。
把浏览器的第 8 字段和 eid 一起用会撞上「fp/eid 绑定校验」，返回 605。

## 坑

1. **`x-api-eid-token` 必须留空**。填了 cookie 里那个 `jdd03...` 的 eid token，会和本地第 8 字段冲突 → 605。留空则 200。
2. **`t` 必须等于 h5st 第 7 字段**。差 1ms 都可能 403。
3. **body 哈希必须重算**。复用旧 h5st 只改 `body` 里的 page → 403（因为 body 参与 SHA256）。
4. **第 8 字段不要跨会话复用**。它和 fp / eid 会话绑定，跨会话即 605。
5. **`pp` 不是插件**。`navigator.plugins` 怎么补都是空，它来自 cookie 的 `pwdt_id`/`pin`/`pt_pin`。
6. **localStorage 键名是 `WQ_dy2_vk`**（2 不是 1），fp 缓存写错键名会每次重新生成 fp。
7. **TLS 指纹**。`api.m.jd.com` 只放行 Firefox 系 JA3；Scrapling 用 `impersonate=["firefox","chrome","safari"]` 随机化可过。
8. **vm 沙箱不要覆盖原生内置对象**。签名 JS 会检测 `Function.prototype.toString` 等；只补缺失项。

## 未确认

- `pagesize` 上限未逐值测（25 可跑通；未测 50/100）。
- 页数上限未测（实测 1~3 页正常；官方前端 `MORE_PAGE_SUM` 有封顶，具体值未确认）。
- 登录态（`pin` 非空）下的价格是否与未登录不同 —— 本次全用未登录会话验证。
- `tk03` 远程 token 的获取路径（`request_algo`）未在本版签名 JS 中命中，本次用 `tk06` 本地 token 已通过。
- `sdtoken` / eid cookie 的精确有效期（观测 >20 分钟仍可用，未测更长）。
