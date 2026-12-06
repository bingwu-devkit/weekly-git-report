# @weekly-git-report/cli

Weekly Git Report 的统一命令行入口。基于 `commander` 构建，提供与 Desktop 对齐的 11 组现代命令树：既支持交互式向导与人类友好排版（`--format human`），也为 Agent、脚本与 CI 提供稳定的 JSON 自动化接口（默认 `--format json`）。

跨入口的工作原理、存储和安全边界见[项目文档](https://github.com/bingwu-devkit/weekly-git-report/blob/main/docs/README.md)。

## 环境要求

- Node.js 22.13+
- Git

## 使用方式

无需安装即可进入交互式菜单：

```sh
npx -y @weekly-git-report/cli@latest
```

也可以全局安装：

```sh
npm install -g @weekly-git-report/cli
weekly --version
weekly --help
weekly <command> --help
```

以下示例使用 `weekly`；一次性运行时可替换为 `npx -y @weekly-git-report/cli@latest`。

## 首次设置

```sh
# 交互式向导（自动检测全局 Git 身份）
weekly init

# 或非交互直接初始化
weekly init --yes
weekly init --author "Alice <alice@example.com>" --output-root ~/weekly-reports

weekly projects add --url git@github.com:org/repo.git
weekly doctor --format human
```

`init` 会创建全局配置、空仓库索引、报告目录和四套默认模板，并校验报告目录与缓存目录不重叠、不嵌套且不直接使用应用配置目录。

## 全局选项

- `-v, --version`：输出 CLI 版本号。
- `-h, --help`：查看全局或任意子命令的完整参数帮助。
- `--format <json|human>`：输出格式，默认 `json`（确保在 PTY、Agent Skill 和脚本环境下始终可安全解析）；传 `--format human` 可切换为人类友好的彩色排版。无参数进入交互菜单 `weekly` 时默认以人类友好模式展示。

## 命令参考（11 组）

| 命令                                                                                                                                  | 交互 | 说明                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------- |
| `weekly`                                                                                                                              | 是   | TTY 中显示覆盖核心工作流的交互菜单；非 TTY 显示帮助       |
| `weekly init [options]`                                                                                                               | 可选 | 初始化配置、目录与四套模板（自动预填 Git 身份）           |
| `weekly overview`                                                                                                                     | 否   | 显示工作区总览、仓库/报告/任务/Run 计数和核心诊断         |
| `weekly doctor`                                                                                                                       | 否   | 深度检查 Git、配置、目录重叠、模板、仓库与报告元数据      |
| `weekly config show \| edit [options]`                                                                                                | 可选 | 查看或编辑全局配置（默认锁定缓存目录，需 `--force` 改）   |
| `weekly projects list \| inspect \| add \| edit \| remove \| enable \| disable \| import \| sync`                                     | 可选 | 完整仓库管理、远程分支检查、启停、批量导入与同步          |
| `weekly templates init \| read \| preview \| write \| reset`                                                                          | 否   | 管理四套报告模板、未保存预览与 revision/force 更新        |
| `weekly reports list \| read \| publish \| trash \| restore \| delete`                                                                | 否   | 浏览/筛选报告库（Summary/Raw/回收站）、阅读、推送与回收站 |
| `weekly runs prepare \| complete \| fail \| generate \| draft \| approve \| regenerate \| retry \| cancel \| publish \| list \| show` | 否   | external-agent 与内置 AI 报告全生命周期管理               |
| `weekly tasks list \| add \| edit \| remove \| enable \| disable \| run \| execute \| schedule`                                       | 否   | 定时任务 CRUD、启停、立即执行与系统原生调度同步           |
| `weekly ai configure \| status \| test \| clear`                                                                                      | 可选 | 管理内置 AI（支持部分更新与掩码状态，不回显明文）         |
| `weekly feishu configure \| status \| test \| clear`                                                                                  | 可选 | 管理飞书群机器人（支持部分更新、清除签名与掩码状态）      |

具体参数以 `weekly <command> --help` 或 `weekly <command> <subcommand> --help` 为准。

## 自动化约定

非交互命令遵循以下约定：

- 默认 `stdout` 只写入 JSON 结果（传 `--format human` 时输出可读排版）。
- 进度、流式增量（`--stream`）与诊断提示写入 `stderr`。
- 配置、参数或流程失败时退出码为 `1`。
- 仓库同步或导入存在项目级错误时返回退出码 `1`，并在结果中保留完整 `errors`。
- 永久删除类操作（`projects remove --delete-cache`、`reports delete`）在非交互模式下强制要求 `--yes`。

## 内置 AI 生成与草稿审核

```sh
# 1. 生成待审核草稿（可选 --stream 将流式增量写到 stderr）
weekly runs generate --type weekly --stream

# 2. 查看草稿
weekly runs draft RUN_ID --raw

# 3. 审核并保存（省略 --file 和 stdin 时直接批准当前草稿；可加 --publish）
weekly runs approve RUN_ID
weekly runs approve RUN_ID --file ./edited.md --publish

# 4. 复用已采集数据重写，或允许空周期重试
weekly runs regenerate RUN_ID --stream
weekly runs retry RUN_ID --allow-empty

# 5. 或一步自动保存并推送
weekly runs generate --type weekly --auto-save --publish
```

## External-agent Run

外部 Agent 使用两阶段协议（支持自定义报告通过 `--template-type` 指定模板）：

```sh
weekly runs prepare --type weekly
weekly runs prepare --type custom --template-type weekly --start 2026-08-01 --end 2026-08-15 --title "迭代总结"
weekly runs complete RUN_ID --file ./weekly-report.md
```

仅预览不保存时在展示后取消，释放单活槽位：

```sh
weekly runs cancel RUN_ID
```

无法完成生成时显式标记失败：

```sh
weekly runs fail RUN_ID --message "生成失败原因"
```

## 报告库与回收站

```sh
# 默认列出 Summary，支持按类型、日期范围、关键词筛选；可用 --kind raw|all 或 --trashed
weekly reports list --type weekly --query "发布" --limit 10
weekly reports list --kind all
weekly reports read "summary/2026/08/2026-08-17_2026-08-23.weekly.md" --raw

# 推送已校验的 Summary 到飞书
weekly reports publish "summary/2026/08/2026-08-17_2026-08-23.weekly.md"

# 回收站操作
weekly reports trash "summary/2026/08/2026-08-17_2026-08-23.weekly.md"
weekly reports list --trashed
weekly reports restore "summary/.trash/.../2026-08-17_2026-08-23.weekly.md"
weekly reports delete "summary/.trash/.../2026-08-17_2026-08-23.weekly.md" --yes
```

## AI 与飞书

非交互配置通过 `stdin` 读取敏感值，避免密钥进入命令行历史或进程参数；更新同一 AI 供应商的模型时可省略 `stdin` 保留原 API Key：

```sh
printf '%s' "$AI_API_KEY" | weekly ai configure --provider openai --model gpt-5.4-mini --accept-data-sharing
weekly ai configure --model gpt-5.4
weekly ai status --format human
weekly ai test

printf '{"webhookUrl":"https://open.feishu.cn/open-apis/bot/v2/hook/xxx"}' | weekly feishu configure
weekly feishu configure --clear-signing-secret
weekly feishu status --format human
weekly feishu test
```

## 开发

```sh
pnpm --filter @weekly-git-report/cli check-types
pnpm --filter @weekly-git-report/cli test
pnpm --filter @weekly-git-report/cli build
```

内部 workspace 包会被打入 CLI 发布产物。Monorepo 开发说明见[开发指南](https://github.com/bingwu-devkit/weekly-git-report/blob/main/docs/development.md)。
