# 欧冶云商：瑞数 6 + 商品搜索翻页（纯协议）

## 结论

- 接口：`POST https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult`
- 防护：瑞数 6（202 挑战页 + 外链 VM + `*O`/`*P` cookie）
- 交付：**不启动浏览器、不使用 nv8/sdenv**。Python 发请求，Node 只负责在最小补环境里执行挑战页自带的 VM，生成 `*P`
- 已验证：连续 5 页，每页 `count=3339`、50 条，首页商品不同

## 文件

```text
case/
├── main.py          # 翻页：每页拿新挑战 -> 跑 Node 生成 *P -> POST 数据接口
└── sign/
    ├── solve.js     # 最小补环境执行挑战页 VM，输出 *P
    ├── challenge.html  # 运行时生成（当前挑战页）
    └── auto.js         # 运行时生成（挑战页外链 VM）
```

`main.py` 不 import 任何浏览器自动化框架；`sign/solve.js` 也不依赖 jsdom/nv8。

## 运行

```bash
cd 训练与测试案例/瑞数/ouyel/case
python3 main.py
```

依赖：`pip install scrapling`，Node.js ≥ 18。

## 每页请求链

```text
1. GET 页面                      -> 202 + *O + 挑战 HTML
2. GET 挑战页里的 auto.js         -> 202KB VM 脚本
3. node sign/solve.js            -> 本地执行 VM，输出 *P
4. POST queryCommodityResult     -> 200 + resultList
```

即 **3 次网络请求 / 页**。`auto.js` 在一轮里通常是同一个文件，可以缓存成 2 次请求/页；当前实现为了简单，每页重新取。

## 关键点

- **一个 `*P` 只能成功请求一次**：第 2 页复用第 1 页的 `*P` 会重新收到 202。所以每页都要重新拿挑战、重新生成 `*P`。
- **最小环境反而能过**：nv8/sdenv 这类“完整浏览器环境”生成的是 235 字符 `*P`，服务端返回 200 空 body；只补 `meta/script/document/navigator/location` 的最小 stub 生成 256 字符 `*P`，可以直接过闸。
- 挑战页里的 inline `$_ts` 和外链 `auto.js` 必须来自**同一次 202 响应**，不能跨挑战混用。
- UA 用 Chrome 150，发包用 `impersonate="chrome150"`；`location` 里的 host/path/search 要与目标页一致。

## 验证

```text
page 0  count 3339  items 50  first 冷轧板卷
page 1  count 3339  items 50  first 无取向电工钢板卷
page 2  count 3339  items 50  first 无取向电工钢板卷
page 3  count 3339  items 50  first 热轧直发卷
page 4  count 3339  items 50  first 镀铝锌板卷
```

## 未确认 / 限制

- 页数上限未逐页测（`count=3339`，`pageSize=50`，理论上约 67 页）。
- 换 `shopCode`、筛选条件、登录态未测。
- `auto.js` 的 URL/内容可能随版本更新；`solve.js` 的 stub 如果遇到新检测，需要补对应字段。
- 挑战页和 `auto.js` 必须同源同次；当前每次请求都重新拉取，未做缓存复用。
