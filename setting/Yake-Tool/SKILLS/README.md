# SKILLS

放 Agent 可按需加载的技能说明。启动时扫描，右侧「SKILL」标签可查看、展开正文、重新扫描。

## 目录布局

三种写法都支持：

```text
SKILLS/
├─ my_skill/
│  └─ SKILL.md              # 标准写法
├─ my_skill/
│  └─ my_skill.md           # 目录名与文件名一致（兼容 opencode）
└─ my_skill.md              # 单文件
```

工作区也可以放：

```text
<workspace>/.Yake/skills/<name>/SKILL.md
```

工作区同名 skill 覆盖全局。

## frontmatter

```markdown
---
name: my_skill
description: 什么时候该用这个 skill；一句话写清触发场景。
---

# My Skill

正文：步骤、约束、示例。相对路径以本 skill 目录为基准。
```

- `name` 是工具参数里的 id；不安全（空格、中文等）时退回目录名。
- `description` 会进入系统提示的 skill 目录，正文不会，只有用户 `@id` 指定或模型调用 `skill` 工具时才加载。
- 目录里的其他文件会列在 `<skill_files>` 中，最多 30 个。

## 使用

- 用户：`@my_skill 按这个规范输出`。
- 模型：调用 `skill` 工具，参数 `{"id":"my_skill"}`。
- UI：SKILL 标签点击卡片展开正文；新增或修改后点「重新扫描」。
