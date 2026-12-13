---
name: mini_output_template
description: 逆向交付的最小输出规范：请求与加密分离、最终回复结构统一。仅在用户明确要求使用本 skill 时生效。
---

# mini_output_template

## 触发条件

**只有用户明确要求**时才使用。本项目代码认这几种写法（命中任意一种即注入本 Skill）：

- `@mini_output_template`
- “使用 mini_output_template”（正文写出 skill id 即可）
- “按输出模板”
- “用输出规范”

未明确指定时，**不要**套用本模板的逆向专属部分（main.py 骨架、请求与加密分离等）；
但通用收尾骨架（`## 结论` 开头 + 文件结构/接口/运行/验证/未确认）已在系统提示词中默认生效，无需本 Skill。

## 作用范围

只规范**最终交付的代码结构和回复格式**。

不改变：

- 分析流程；
- 工具选择；
- 推理过程；
- 是否使用浏览器做侦察/补环境。

## 硬约束

- 最终可复现代码不依赖浏览器自动化框架；
- 请求与加密逻辑分开；
- 请求用 Scrapling，带随机 TLS 指纹；
- 加密参数由 JS 文件提供，Python 只负责调用；
- 没有提取要求时，响应原样打印，不做数据处理；
- 没有加密时，明确写“无加密”，不要硬造 `sign.js`。

## main.py 简洁性（强制执行）

`main.py` 是给人看的脚本，不是工程项目。必须能从上往下一眼读完。

- **目标 ≤50 行**（唯一的签名/加密函数不计入）；
- 只允许 **1 个**辅助函数：签名/加密函数；没有签名时，一个函数都不要写；
- 禁止 `argparse`、`main()`、`load_session()`、`build_params()`、`fetch_page()`、`init()` 这类拆分；
- 禁止 class、类型注解、日志封装、重试封装、`try/except` 包住整个流程；
- 禁止为“以后可能扩展”预留参数、配置项、开关；
- 多页就用最简 `for page in range(1, 4):` 内联循环，不要抽成函数；
- 配置直接写成顶部常量或内联字面量，不要做配置系统；
- 参数名、变量名直白，让人能顺着读：`session` → `params` → `signed` → `query` → `response`；
- 只有真正会出错且有意义的单点才写 `try`，否则让异常直接抛出。

判断标准：一个不懂逆向的人，扫一眼就能说出“请求哪个接口、签名怎么来、循环几页”。做不到就是不合格。

## main.py 反例（不要生成）

```python
# 反例：函数套函数，读半天不知道主流程
def load_session(): ...
def get_h5st(params, function_id, fp, ua): ...
def build_params(page, pagesize, area=""): ...
def fetch_page(session, page, pagesize): ...
def main():
    parser = argparse.ArgumentParser()
    ...
if __name__ == "__main__":
    main()
```

```python
# 正例：顶层直读，只有一个签名函数
import json
import subprocess
from scrapling.fetchers import Fetcher

session = json.load(open("session.json"))
headers = {...}

def get_h5st(params):
    ...

for page in range(1, 4):
    params = {...}
    signed = get_h5st(params)
    query = {...}
    response = Fetcher.get(...)
    print(response.body.decode("utf-8", "ignore"))
```

## 文件结构

```text
<case>/
├── main.py          # Scrapling 请求；只负责组装参数和发请求
├── sign.js          # 加密/签名逻辑；只负责输入 → 输出
└── README.md        # 运行方式、参数说明、验证结果
```

如果加密逻辑复杂，可拆成：

```text
<case>/
├── main.py
├── sign/
│   ├── index.js
│   └── wasm/...
└── README.md
```

## main.py 最小骨架

```python
import json
import subprocess
from scrapling.fetchers import Fetcher


def get_sign(params: dict) -> str:
    """调用 Node 加密文件，返回签名/加密参数。"""
    result = subprocess.run(
        ["node", "sign.js", json.dumps(params, ensure_ascii=False)],
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


url = "https://example.com/api"
headers = {
    # 只放真实请求需要的头
}
cookies = {
    # 登录/会话相关
}
params = {
    # 明文参数
}

# 需要加密/签名的参数，一眼能看出是哪一个
params["sign"] = get_sign(params)

response = Fetcher.get(
    url,
    headers=headers,
    cookies=cookies,
    params=params,
    impersonate=["chrome", "firefox", "safari"],
)

# 没有提取要求时：原样打印
print(response.text)
```

## sign.js 最小骨架

```js
// 输入：JSON 字符串（明文参数）
// 输出：一行签名/加密结果，写到 stdout
const input = JSON.parse(process.argv[2] || "{}");

function sign(params) {
  // 只保留必要的加密逻辑
  return "...";
}

process.stdout.write(String(sign(input)));
```

## 最终回复格式

```markdown
## 结论
一句话说明：接口是什么、是否有加密、最终交付是什么。

## 文件结构
```text
<case>/
├── main.py
├── sign.js
└── README.md
```

## 接口
- method / URL
- 必要参数
- 分页 / 翻页方式

## 加密 / 签名
- 类型：无 / 哈希 / 加密 / 签名
- 文件与位置：
- 输入：
- 输出：
- key / IV / salt 来源：

## 运行
```bash
python main.py
```

## 验证
- 实际返回状态
- 数据/字段是否与页面一致
- 关键证据（文件、行号、样本）

## 未确认
- 没确认的部分，明确写出来
```

## 输出要求

- **回复第一行必须是 `## 结论`，前面不允许任何前言、过程说明、寒暄**；
- **调用工具前后不要输出过程叙述**，不要直播“我先看看 / 已确认 / 现在写文件 / 跑一下验证”，中间全部保持静默，只在最后一次性给出结果；
- 只允许模板里的段落，不要在段落之外插入额外说明；
- 先结论，后证据；
- 不贴整份 bundle，只贴关键 5–15 行；
- 请求参数和加密参数分开展示；
- 代码块能直接复制；
- 不知道就写“未确认”，不要编造。

## 禁止

- 把签名逻辑塞进 `main.py`；
- 把 `main.py` 写成工程化脚手架（函数拆分、argparse、类、重试、日志）；
- 在 `## 结论` 前写前言或过程说明；
- 在工具调用之间输出“我正在…”“现在…”“已验证…”这类进度叙述；
- 默认使用 Playwright/Puppeteer/Selenium/Camoufox；
- 对响应做无要求的清洗、字段裁剪、格式化；
- 未指定 skill 时套用本模板；
- 用本模板改变 Agent 的分析流程。
