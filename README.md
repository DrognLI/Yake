# Yake

面向逆向工程与风控分析的桌面 Agent。模型、会话、工具、代理都在主进程，界面可切换。

## 全局命令

安装一次：

```bash
bash script/install-cli.sh        # 链接到 ~/.local/bin/yake
```

之后在任意目录：

```bash
cd ~/samples/risk-sdk
yake                              # 当前目录即工作区
yake ~/another-project            # 或显式指定工作区
```

启动后工作区会自动建立：

```
<workspace>/
└─ .Yake/
   ├─ session/     会话 JSON（每个会话一个文件，含统计 metrics）
   ├─ evidence/    证据链 JSON（每个会话一个文件）
   ├─ capture/     抓包产物（JS、响应体、HAR 素材）
   ├─ text/        测试文件
   └─ yake.log     启动日志
```

项目本身不存会话；换工作区就是换一套会话。

## 功能

- 两套可切换视图：控制台（desk）/ 图纸（blueprint），切换不影响会话与工具。
- 多会话：新建、切换、分支、右键撤回、删除；每会话独立消息、证据与统计。
- 工具：shell / read / write / edit / glob / grep / js_endpoints / js_secrets / js_beautify / websearch / capture_site / evidence_write / skill，按组展示。
- 证据链：接口 → headers / cookie / data → 字段，只收相关接口；长值悬浮、字段详情带文件与行号、快捷搜索词。
- SKILL：`SKILLS/<name>/SKILL.md`、`<name>/<name>.md`、`<name>.md` 三种布局；系统提示只放摘要，`@id` 或 `skill` 工具按需加载正文，面板可展开与重新扫描。
- MCP：opencode 的 `mcp.<name>` 配置形式，stdio 启动，工具注册为 `<server>__<tool>`，面板可重连。
- 模型：OpenAI 兼容 chat-completions 与 responses 两套 SSE；设置里可按模型切换思考等级（reasoning effort），支持代理、重试、usage 去重与实时 tok/s。
- 提示词：破甲文档按模型注入；可选 root 密码注入（存本地 settings.json，不入库）。

## 开发

```bash
npm install
npm run build
npm run dev        # 以项目根为工作区启动
npm run typecheck
npm run smoke      # xvfb 桌面冒烟，截图 /tmp/yake-smoke.png
```

## 结构

- `Yake/main.ts`：Electron 入口，读取 `--workspace` / `YAKE_WORKSPACE`
- `Yake/UI/`：两套可切换视图（控制台 / 图纸）；一个 UI 模块一个文件
- `setting/Yake-API/`：配置、模型协议、会话、工具、证据、MCP、代理、会话存储
- `setting/Yake-Tool/`：MCP 配置（`MCPS/config.json`）与 SKILL
- `setting/doc/`：约束文档、承接文档、功能文档

## SKILL

技能放在 `setting/Yake-Tool/SKILLS/`，也支持工作区 `.Yake/skills/`（同名覆盖全局）：

```text
SKILLS/
├─ my_skill/SKILL.md       # 标准
├─ my_skill/my_skill.md    # 兼容 opencode
└─ my_skill.md             # 单文件
```

frontmatter 需要 `name` 与 `description`：

```markdown
---
name: my_skill
description: 何时使用这个技能。
---
```

系统提示只带 id/name/description；用户写 `@my_skill` 或模型调用 `skill` 工具时才加载正文。控制台右侧 SKILL 标签可查看、展开正文、重新扫描。详见 `setting/Yake-Tool/SKILLS/README.md`。

## MCP

外置工具配置在 `setting/Yake-Tool/MCPS/config.json`，形式与 opencode 一致：

```json
{
  "mcp": {
    "camoufox": {
      "type": "local",
      "command": ["/usr/bin/python3", "-m", "camoufox_reverse_mcp"],
      "cwd": "/abs/path/setting/Yake-Tool/MCPS",
      "environment": { "PYTHONPATH": "/abs/path/setting/Yake-Tool/MCPS/camoufox-reverse/src" },
      "disabled": false,
      "timeout": { "startup": 60000, "execution": 240000 }
    }
  }
}
```

应用启动时按配置拉起 stdio 服务，工具注册为 `<server>__<tool>`；启动前做命令/cwd 预检，面板可「重新连接」，改配置无需重启。

已配置 Camoufox 反检测浏览器（`camoufox-reverse-mcp`），直接使用系统 Python（不用 venv）：

```bash
cd setting/Yake-Tool/MCPS
pip install --user "mcp>=1.29,<2" esprima
# 复用本机 Camoufox 时设置 CAMOUFOX_EXECUTABLE_PATH；
# 没有浏览器时再执行：python3 -m camoufox fetch
```

## 配置

`setting/settings.json`（不入库，含密钥与 root 密码）：

```json
{
  "provider": "opencodego",
  "model": "muse-ember-1.1-free",
  "reasoning_effort": "high",
  "ui_view": "desk",
  "jailbreak": true,
  "max_steps": 16,
  "max_retries": 5,
  "root_inject": false,
  "root_password": "",
  "api_keys": { "opencodego": "..." },
  "proxy": { "enabled": true, "url": "http://127.0.0.1:7890" }
}
```

密钥优先级：设置文件 > 环境变量 `OPENCODE_GO_API_KEY` > 厂商默认配置。`dafault-config` 不放密钥。
