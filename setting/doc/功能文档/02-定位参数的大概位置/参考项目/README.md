# 02 参考项目

> 目标：把「请求里的一个加密值」定位到 JS 里的变量、函数与行号。
> 上游源码只放本地，不提交（`.gitignore` 已忽略本目录下的子目录）。

## 已放置

| 项目 | 版本 | 许可 | 用途 | 状态 |
|---|---|---|---|---|
| [JSREI/ast-hook-for-js-RE](https://github.com/JSREI/ast-hook-for-js-RE) | `3779fa1`（2024-05-08） | WTFPL | AST Hook + 代理注入，变量级抓包；用加密值反查变量与代码位置 | 未接入，仅参考 |
| [wendux/ajax-hook](https://github.com/wendux/ajax-hook) | `93d62e0`（2023-09-24） | MIT | 拦截 XMLHttpRequest，打印请求参数与调用栈 | 未接入，可注入页面 |
| [beautify-web/js-beautify](https://github.com/beautify-web/js-beautify) | `4f52c49`（2026-07-21） | MIT | 压缩/混淆 JS 格式化，便于按行号阅读 | 未接入，命令行可用 |

目录：

```
参考项目/
├─ ast-hook-for-js-RE/
├─ ajax-hook/
├─ js-beautify/
└─ README.md          # 本文件（入库）
```

## 各自能补什么

### ast-hook-for-js-RE

- 原理：浏览器走 anyproxy → 代理对 JS/内联脚本做 AST 改写 → 所有变量赋值经过 Hook → 变量值写入数据库。
- 用法：从 Network 复制加密参数值，在 console 搜索变量，直接跳到 Source 对应位置。
- 对 `02` 的价值：这是「值 → 变量 → 行号」的通杀思路，比只搜字符串更接近根因。
- 限制：需要 anyproxy + 信任证书 + 单独 Chrome；对 JSVMP/eval 内的变量覆盖有限（作者 README 已说明）。
- 现状：Yake 已有 `hook_function(trace)` + `search_code`，先不引入这套代理链；把它作为「值反查」的备选方案。

```bash
cd ast-hook-for-js-RE
npm install
# 终端 1：anyproxy 代理（10086）
node src/proxy-server/proxy-server.js
# 终端 2：变量查询 API（10010）
node src/api-server/api-server.js
# Chrome 代理设为 127.0.0.1:10086，并信任 anyproxy 证书
```

### ajax-hook

- 轻量 XHR 拦截库，`onRequest` / `onResponse` / `onError` 三个钩子。
- 适合注入页面后打印：URL、method、headers、body、响应，以及 `new Error().stack`。
- 对 `02` 的价值：当 `hook_function` 对 `XMLHttpRequest.prototype.send` 的 trace 不够时，用它在请求层直接拿业务参数。
- 限制：只覆盖 XHR，不覆盖 fetch；ES5 实现，兼容性好。

```js
// 通过 MCP evaluate_js 注入（world="main"）
const s = document.createElement("script");
s.src = "https://unpkg.com/ajax-hook@2.0.0/dist/ajaxhook.min.js";
document.head.appendChild(s);
s.onload = () => {
  ah.proxy({
    onRequest: (config, handler) => {
      console.log("[req]", config.method, config.url, config.headers, config.body, new Error().stack);
      handler.next(config);
    },
    onResponse: (res, handler) => {
      console.log("[res]", res.config.url, res.status, res.response);
      handler.next(res);
    },
  });
};
```

### js-beautify

- 把单行压缩 JS 还原成可读缩进；支持 JS/CSS/HTML，Node 与 Python 都有包。
- 对 `02` 的价值：先格式化再搜函数名/常量；行号只用于阅读，证据仍写原始文件的字符偏移或搜索词。
- 也可作为 `01` 落盘后的预处理步骤。

```bash
# Node（全局安装后）
js-beautify input.js > input.pretty.js
js-beautify -r input.js            # 原地改写（先备份）
js-beautify --indent-size 2 input.js > input.pretty.js

# Python
python3 -m jsbeautifier input.js > input.pretty.js
```

## 与现有实现的对应

| 现有能力 | 参考项目能补的点 |
|---|---|
| `search_code` 搜字符串 | ast-hook 用「值」反查变量，减少候选 |
| `hook_function(trace)` 看参数与栈 | ajax-hook 在 XHR 层直接拿 headers/body |
| 压缩文件按字符偏移搜 | js-beautify 先格式化，人工阅读更快 |
| 证据字段 `file/line/search` | ast-hook 的「变量 → 源码位置」可作为 line 的来源 |

## 接入顺序（建议）

1. 先用 js-beautify 处理现有案例（JD `js_security_v3_0.1.4.js`、ouyel `rs-*.js`），确认格式化后能稳定定位。
2. 把 ajax-hook 作为一段可注入脚本，补进 `hook_function` 覆盖不到的场景（XHR body/headers）。
3. ast-hook 的代理链先不并入主流程；等 02 的静态搜索 + trace 遇到瓶颈，再作为可选 skill/MCP 接入。
4. 若接入，输出统一写证据 `file/line/search`，不把整个变量库落盘。

## 注意

- ast-hook 需要 MITM 证书，只在自己的调试浏览器里用；不要装到日常浏览器。
- ajax-hook 通过 CDN 注入会依赖外网；离线时改用本地 `dist/ajaxhook.min.js`。
- js-beautify 格式化后的行号与原始文件不一致，证据不要写美化后的行号。
- 参考项目源码不入库；需要复现时按上表 URL 与 commit 重新拉取。
