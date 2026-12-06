---
"@weekly-git-report/mcp": minor
---

补全外部 Agent 报告协议闭环并新增严格脱敏的只读查询能力：新增 `cancel_report`、`get_run`、`list_runs`、`publish_saved_report` 工具，为 `prepare_report` 支持自定义报告 `templateType`；新增 `get_overview`、`list_projects`、`list_reports`、`read_report`、`read_template` 只读查询工具（不返回 Raw、回收站、本地路径、远程 URL、作者邮箱或密钥）；补充全量工具 MCP `annotations`、`generate-report` 与 `review-recent-reports` Prompts，并修复 Server 版本号硬编码为 `0.0.0` 的问题。
