# UI 设计 Skill 参考

来源：<https://github.com/anthropics/skills>（`main` 分支，2026-12-11 抓取）
供 Yake 的界面设计参考使用，不参与应用运行时。

## 已收录

| 目录 | 内容 | 用途 |
|------|------|------|
| `frontend-design/` | 视觉方向、排版、布局与自我批评方法 | 每套界面的立意与反模板检查 |
| `theme-factory/` | 主题生成方法 + 10 套主题 token（`themes/*.md`） | 配色与语义 token 的组织 |
| `brand-guidelines/` | 品牌一致性规则 | 跨界面统一 |
| `canvas-design/` | 画布、版式、字体选择 | 版面与视觉层级 |

`theme-factory/LICENSE.txt` 为随包保留的许可文本。

## 抓取方式

通过 GitHub contents API（base64 解码）逐文件拉取，只保留 `.md` / `.txt` 文档；
未拉取 `canvas-design/canvas-fonts/` 下的字体等大文件。

## 许可

各 `SKILL.md` 头部的 `license` 字段指向上游仓库的 `LICENSE.txt`。
使用或再分发前请核对上游许可；本目录的 `theme-factory/LICENSE.txt` 为原文保留。

## 对 Yake 的直接结论

1. 先定主题再排版：界面要能看出是「逆向/风控工具」，而不是通用聊天壳。
2. 避免模板默认：暖米色 + 衬线 + 陶土色、近黑 + 荧光绿、通用 SaaS 卡片阴影，都是常见「AI 味」。
3. 把大胆集中在一处：一张图、一个检查器、一块证据墙，其余保持克制。
4. 文案是设计内容：按钮说清楚发生什么，错误说明原因与修复方式。
