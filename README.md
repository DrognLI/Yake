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
   ├─ session/     会话 JSON（每个会话一个文件）
   ├─ text/        测试文件
   └─ yake.log     启动日志
```

项目本身不存会话；换工作区就是换一套会话。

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
- `Yake/UI/`：两套可切换视图（控制台 / 图纸）
- `setting/Yake-API/`：配置、模型协议、会话、工具、代理、会话存储
- `setting/doc/`：约束文档与承接文档

## MCP

外置工具配置在 `setting/Yake-Tool/MCPS/config.json`。应用启动时会按配置拉起 stdio MCP 服务，把工具注册为 `<server>__<tool>`。

已配置 Camoufox 反检测浏览器（`camoufox-reverse-mcp`），直接使用系统 Python（不用 venv）：

```bash
cd setting/Yake-Tool/MCPS
pip install --user "mcp>=1.29,<2" esprima
# 配置为 opencode 的 mcp.<name> 形式，command=["/usr/bin/python3", ...]，
# environment.PYTHONPATH 指向 camoufox-reverse/src
# 没有浏览器时再执行：python3 -m camoufox fetch
```

## 配置

`setting/settings.json`（不入库）：

```json
{
  "provider": "opencodego",
  "model": "deepseek-v4.1-flash",
  "ui_view": "desk",
  "max_steps": 16,
  "max_retries": 1,
  "api_keys": { "opencodego": "..." },
  "proxy": { "enabled": false, "url": "" }
}
```

密钥优先级：设置文件 > 环境变量 `OPENCODE_GO_API_KEY` > 厂商默认配置。
