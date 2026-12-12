# MCP 工具文档

> 状态：已接通并验证（Camoufox）。
> 配置：`setting/Yake-Tool/MCPS/config.json`

## 1. 它是什么

Yake 启动时会按配置拉起 stdio MCP 服务，把服务端工具注册成 Agent 工具：

- 工具名：`<server>__<tool>`，例如 `camoufox__navigate`
- 描述：`[MCP <server>] <原始描述>`
- 参数：直接使用服务端返回的 JSON Schema
- 调用：`tools/call`，返回 `content[].text` 拼接；`isError` 会转成工具失败

MCP 工具和内置工具（`shell` / `read` / `write` / `grep` / `capture_site` 等）共用同一个工具注册表。

## 2. 配置格式

配置形式移植自 opencode 的 `mcp.<name>`：

```json
{
  "version": 1,
  "timeout": { "startup": 60000, "catalog": 30000, "execution": 240000 },
  "mcp": {
    "camoufox": {
      "type": "local",
      "command": ["/usr/bin/python3", "-m", "camoufox_reverse_mcp"],
      "cwd": "/home/kali/桌面/Yake/setting/Yake-Tool/MCPS",
      "environment": {
        "PYTHONPATH": "/home/kali/桌面/Yake/setting/Yake-Tool/MCPS/camoufox-reverse/src",
        "CAMOUFOX_EXECUTABLE_PATH": "/home/kali/指纹浏览器/Camoufox/camoufox"
      },
      "disabled": false,
      "timeout": { "startup": 60000, "execution": 240000 }
    }
  }
}
```

字段（与 opencode 一致）：

| 字段 | 说明 |
|------|------|
| `type` | `local` 或 `remote`；当前只实现 `local` |
| `command` | 数组：第一项是可执行文件，其余是参数 |
| `cwd` | 工作目录；相对路径按 workspace 解析，建议写绝对路径 |
| `environment` | 追加环境变量 |
| `disabled` | true 时跳过 |
| `timeout.startup` | 建立连接 + initialize |
| `timeout.catalog` | tools/list 等发现请求 |
| `timeout.execution` | tools/call |

顶层的 `timeout` 作为所有 server 的默认值，单个 server 可覆盖。

旧的 `servers: [{ id, command, args, ... }]` 数组格式仍兼容，不需要改老配置。

启动时会先检查命令与 cwd 是否存在，错误里会带上 `command=... cwd=...`。

改完配置点右侧 MCP 标签的「重新连接」即可生效（不必重启）。启动日志会打印：

```
[mcp] camoufox: 44 tools
```

失败时打印 `[mcp] <id>: <错误>`，应用继续启动。

## 3. Camoufox 服务

用的是 `WhiteNightShadow/camoufox-reverse-mcp`（Python，44 个工具）：

- 反指纹浏览器
- 网络捕获：`network_capture` / `list_network_requests` / `get_network_request`
- 脚本：`scripts` / `search_code` / `extract_script`
- 动态：`evaluate_js` / `hook_function` / `inject_hook_preset` / `hook_jsvmp_interpreter`
- 导出与重放：`export_network_capture` / `replay_request` / `save_response_body`

### 安装（本机已做）

服务源码在 `setting/Yake-Tool/MCPS/camoufox-reverse`（不入库）。**不使用 venv**，直接用系统 Python + `PYTHONPATH`。

```bash
cd setting/Yake-Tool/MCPS
git clone --depth 1 git@github.com:WhiteNightShadow/camoufox-reverse-mcp.git camoufox-reverse
pip install --user "mcp>=1.29,<2" esprima -i https://mirrors.aliyun.com/pypi/simple/
```

系统 Python 里需要已有 `camoufox` 与 `playwright`（本机已有：camoufox 0.5.9 + playwright 1.60）。

配置里：

```
command: /usr/bin/python3
args: ["-m", "camoufox_reverse_mcp"]
env.PYTHONPATH: /home/kali/桌面/Yake/setting/Yake-Tool/MCPS/camoufox-reverse/src
env.CAMOUFOX_EXECUTABLE_PATH: /home/kali/指纹浏览器/Camoufox/camoufox
```

没有现成浏览器时，才需要 `python3 -m camoufox fetch`（约 1.3GB）。

### 已验证

用本地测试站验证：

1. `launch_browser(headless=true)` → `status: launched`
2. `network_capture(action=start, capture_body=true)`
3. `navigate(url)` → 页面与脚本请求被捕获
4. `list_network_requests` → `GET /`、`GET /js/app.js`、`POST /api/report`
5. `get_network_request(id=3)` → 完整 request headers、postData、response body

## 4. 定位接口并生成 cURL

工具链：

```
launch_browser → network_capture(start) → navigate → 操作页面
→ network_capture(stop) → list_network_requests
→ get_network_request(request_id) → 拼 cURL
```

用 `get_network_request` 的字段拼：

```bash
curl 'URL' -X METHOD \
  -H 'header: value' \
  -H 'Cookie: a=b; c=d' \
  --data-raw 'POST_DATA' \
  --compressed
```

注意：

- 跳过 `content-length`、`host` 等由 curl 自动生成的头。
- `postData` 为 JSON/表单原文，直接作为 `--data-raw`。
- Cookie 在 `request_headers.cookie` 里。
- cURL 不还原 TLS/JA3、JS 环境与设备指纹；目标校验这些时回放会失败，但接口定位与字段记录不受影响。
- 导出的请求详情含 Cookie/Authorization，只写本地工作区。

当前 UI 还没有「复制 cURL」按钮；Agent 可以取到全部字段并生成命令。后续在证据链接口节点上加入口。

## 5. 新增一个 MCP

1. 在 `config.json` 的 `mcp` 下加一项，键名即 server id：`type: "local"`、`command: string[]`、`cwd`、`environment`、`disabled`。
2. 点右侧 MCP 标签的「重新连接」，看状态与 `[mcp] <id>: N tools` 日志。
3. 在 MCP 标签确认工具列表（默认折叠）；「工具」标签里会出现 `<id>__<tool>`。

## 6. 排错

| 现象 | 处理 |
|------|------|
| `[mcp] id: ... exited` | 看错误里的 stderr；先手动执行 `command args` |
| 启动时连接失败（如 ENOENT） | 修好命令 / PYTHONPATH 后点 MCP 标签右上角**重新连接**，不必重启应用 |
| 初始化超时 | 调大 `initTimeoutMs`；首次导入可能较慢 |
| 工具调用超时 | 调大 `timeoutMs`；浏览器启动/下载会超过默认值 |
| 工具名冲突 | 改 `id`；工具名截断到 64 字符 |
| 浏览器起不来 | 检查 `CAMOUFOX_EXECUTABLE_PATH` 是否指向可执行文件 |
