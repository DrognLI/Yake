# 01 参考项目

> 放大镜：先在成熟项目里找可复用的思路/命令，再决定是否接入 Yake。
> 上游源码只放本地，不提交（`.gitignore` 已忽略本目录下的子目录）。

## 已放置

| 项目 | 版本 | 许可 | 用途 | 状态 |
|---|---|---|---|---|
| [projectdiscovery/katana](https://github.com/projectdiscovery/katana) | `279bfaa`（2026-12-12） | MIT | 爬虫：JS 解析、source map、headless 抓取、范围控制 | 未接入，仅参考/命令行 |
| [GerbenJavado/LinkFinder](https://github.com/GerbenJavado/LinkFinder) | `1debac5`（2024-04-13） | MIT | 从 JS 提取接口与参数（正则 + jsbeautifier） | 未接入，仅参考 |
| [m4ll0k/SecretFinder](https://github.com/m4ll0k/SecretFinder) | `d06119d`（2024-05-26） | GPL-3.0 | 从 JS 找硬编码 key/token/authorization（签名密钥常用） | 未接入，仅参考 |

目录：

```
参考项目/
├─ katana/
├─ LinkFinder/
├─ SecretFinder/
└─ README.md          # 本文件（入库）
```

## 各自能补什么

### katana

- 标准模式 + headless 模式；`-jc` 解析 JS 与 source map，`-jsl` 用 jsluice 提取接口。
- 适合「批量枚举一个站点的页面与 JS」，补 `capture_site` 只抓单页的短板。
- 不替代 `capture_site`：katana 不做会话内证据合并，也不写 `.Yake/evidence`。
- 可先作为外部命令使用，验证有效后再考虑包装成工具。

```bash
# 在参考项目目录内构建（需要 Go）
go build -o katana ./cmd/katana

# 抓页面 + JS 里的接口，输出 JSON
./katana -u https://TARGET/ -jc -jsl -d 3 -jsonl -o /tmp/katana.jsonl

# 走代理、带登录头
./katana -u https://TARGET/ -jc -headless -H 'Cookie: SESSION=...' -proxy http://127.0.0.1:7890
```

### LinkFinder

- 用一组正则从 JS 中提取完整 URL、绝对/相对路径、带参数路径。
- 适合对 `01` 已落盘的 `scripts/*.js` 做二次扫描，补「页面没触发但代码里存在」的接口。
- 依赖 `jsbeautifier`；`-o cli` 模式不做美化，速度快。

```bash
python3 LinkFinder/linkfinder.py -i '.Yake/capture/<ts>/scripts/*.js' -o cli
python3 LinkFinder/linkfinder.py -i '.Yake/capture/<ts>/scripts/app.js' -r '^/api/' -o cli
```

### SecretFinder

- 在 LinkFinder 基础上扩了敏感信息正则：apikey、token、authorization、jwt 等。
- 对 `03` 有用：签名 key/salt 常以常量形式出现在 JS 里，先扫一遍能省大量时间。
- GPL-3.0：只作独立命令行参考，不把代码拷进 Yake 源码。

```bash
python3 SecretFinder/SecretFinder.py -i '.Yake/capture/<ts>/scripts/*.js' -o cli
python3 SecretFinder/SecretFinder.py -i https://TARGET/app.js -o cli -p 127.0.0.1:7890
```

## 与现有实现的对应

| 现有能力 | 参考项目能补的点 |
|---|---|
| `capture_site` 单页抓 XHR | katana 批量爬页面、跟随 JS 里的链接 |
| `capture_site` 只存 initiator 脚本 | katana `-jc` 解析 source map，找更多脚本 |
| 证据链只记已触发接口 | LinkFinder 从静态 JS 里挖未触发接口 |
| `03` 手工找 key/salt | SecretFinder 先扫敏感常量 |

## 接入顺序（建议）

1. 先用命令行跑通 katana / LinkFinder / SecretFinder，确认对现有案例（JD、宝钢、ouyel）有增量。
2. 只把「稳定且低依赖」的能力包成工具；优先 LinkFinder 的本地文件扫描，其次是 katana 的批量枚举。
3. 外部命令统一走工作区、走代理，输出落到 `.Yake/capture/<ts>/scan/`，再合并进证据。
4. 不复制 GPL 代码进 Yake；MIT 项目也要保留来源与许可。

## 注意

- 这些是上游完整仓库，未在本项目内执行过；运行前先看 `requirements.txt` / `go.mod`。
- 不要把抓到的 cookie、token、签名写入仓库或日志。
- 参考项目源码不入库；需要复现时按上表 URL 与 commit 重新拉取。
