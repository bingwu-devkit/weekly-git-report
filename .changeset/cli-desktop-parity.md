---
"@weekly-git-report/cli": major
---

基于 `commander` 重构 CLI 底座并集成 Desktop 核心业务能力：补齐 `--version`、全子命令 `--help` 与全局 `--format json|human`（默认 JSON 保障自动化与 PTY 兼容）；新增报告库与回收站（`reports list/read/publish/trash/restore/delete`）、内置 AI 生成与草稿审核流（`runs generate/draft/approve/regenerate/retry --allow-empty`）、工作区总览 `overview`、`config show`、仓库 `inspect/enable/disable` 与非交互参数化、模板 `preview` 与 `reset --revision`，以及 AI/飞书部分更新与掩码状态；修复 `doctor` 校验 `custom` 模板失败与 `projects import` 混写 stdout 的问题；移除旧的低阶命令 `collect`、`raw`、`summary` 及 `--since/--until` 日期别名。
