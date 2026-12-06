import { readFile } from "node:fs/promises";
import type { Command } from "commander";

import type { ReportRunStatus, ReportType } from "@weekly-git-report/shared";
import {
  approveReportRun,
  cancelReportRun,
  completeExternalRun,
  failExternalRun,
  generateManualReport,
  getReportRun,
  listReportRuns,
  maintainReportRuns,
  prepareReportRun,
  publishReportRun,
  readRunDraft,
  regenerateReportRun,
  resolveCurrentPeriod,
  retryReportRun,
} from "@weekly-git-report/workflow";

import { formatRunHuman, formatRunsHuman } from "../utils/formatters.js";
import { printResult, readOptionalStdin, readStdin } from "../utils/output.js";
import {
  collectOption,
  parseInteger,
  parsePeriodOptions,
  parseReportType,
  parseRunStatus,
} from "../utils/parsers.js";

export function registerRunsCommand(program: Command): void {
  const cmd = program
    .command("runs")
    .description("管理 external-agent 与内置 AI 的 ReportRun 生命周期");

  cmd
    .command("prepare")
    .description("准备一次 external-agent Run（同步、采集并输出模板和脱敏输入）")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType, "weekly")
    .option("--template-type <type>", "自定义报告使用的模板类型", parseReportType)
    .option("--start <YYYY-MM-DD>", "周期开始日期")
    .option("--end <YYYY-MM-DD>", "周期结束日期")
    .option("--title <title>", "自定义报告标题")
    .option("--report-id <id>", "重新生成原自定义报告时沿用的 reportId")
    .option("--project <idOrName>", "筛选仓库 ID 或名称（可重复）", collectOption, [])
    .option("--context <facts>", "Git 无法表达的补充背景事实")
    .action(
      async (options: {
        type: ReportType;
        templateType?: ReportType;
        start?: string;
        end?: string;
        title?: string;
        reportId?: string;
        project: string[];
        context?: string;
      }) => {
        const period = parsePeriodOptions(options.start, options.end);
        if (options.type === "custom" && !period) {
          throw new Error("Custom reports require --start and --end.");
        }
        const result = await prepareReportRun({
          reportType: options.type,
          ...(options.templateType ? { templateType: options.templateType } : {}),
          period: period ?? resolveCurrentPeriod(options.type as Exclude<ReportType, "custom">),
          ...(options.reportId ? { reportId: options.reportId } : {}),
          ...(options.title ? { title: options.title } : {}),
          generator: "external-agent",
          trigger: "external-agent",
          projectIds: options.project,
          ...(options.context ? { userContext: options.context } : {}),
        });
        printResult(
          {
            runId: result.run.id,
            run: result.run,
            template: result.template,
            generationInput: result.generationInput,
            generationInputFile: result.generationInputFile,
          },
          (data) => formatRunHuman(data.run),
        );
      },
    );

  cmd
    .command("complete <runId>")
    .description("提交 external-agent 生成的 Markdown 并完成 Run")
    .option("--file <path>", "最终报告 Markdown 文件路径（省略时从 stdin 读取）")
    .option("--publish", "保存后推送到飞书")
    .option("--force", "覆盖关联信息异常的既有报告（原文件会备份到 .history）")
    .action(
      async (runId: string, options: { file?: string; publish?: boolean; force?: boolean }) => {
        const content = options.file ? await readFile(options.file, "utf8") : await readStdin();
        const run = await completeExternalRun(runId, content, {
          publish: Boolean(options.publish),
          force: Boolean(options.force),
        });
        printResult(run, formatRunHuman);
      },
    );

  cmd
    .command("fail <runId>")
    .description("显式结束仍处于 generating 的 external-agent Run")
    .option("--message <reason>", "失败原因", "External Agent reported a failure.")
    .action((runId: string, options: { message: string }) => {
      const run = failExternalRun(runId, options.message);
      printResult(run, formatRunHuman);
    });

  cmd
    .command("generate")
    .description("调用内置 AI 生成报告（默认进入待审核草稿态，可配合 --auto-save/--publish）")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType, "weekly")
    .option("--template-type <type>", "自定义报告使用的模板类型", parseReportType)
    .option("--start <YYYY-MM-DD>", "周期开始日期")
    .option("--end <YYYY-MM-DD>", "周期结束日期")
    .option("--title <title>", "自定义报告标题")
    .option("--report-id <id>", "重新生成原自定义报告时沿用的 reportId")
    .option("--project <idOrName>", "筛选仓库 ID 或名称（可重复）", collectOption, [])
    .option("--context <facts>", "补充背景事实")
    .option("--auto-save", "生成后直接保存为正式 Summary，不等待审核")
    .option("--publish", "自动保存后推送到飞书（须配合 --auto-save）")
    .option("--allow-empty", "周期无提交时仍继续生成空周期报告")
    .option("--stream", "将 AI 流式输出实时打印到 stderr")
    .action(
      async (options: {
        type: ReportType;
        templateType?: ReportType;
        start?: string;
        end?: string;
        title?: string;
        reportId?: string;
        project: string[];
        context?: string;
        autoSave?: boolean;
        publish?: boolean;
        allowEmpty?: boolean;
        stream?: boolean;
      }) => {
        const period = parsePeriodOptions(options.start, options.end);
        if (options.type === "custom" && !period) {
          throw new Error("Custom reports require --start and --end.");
        }
        const run = await generateManualReport({
          reportType: options.type,
          ...(options.templateType ? { templateType: options.templateType } : {}),
          period: period ?? resolveCurrentPeriod(options.type as Exclude<ReportType, "custom">),
          ...(options.reportId ? { reportId: options.reportId } : {}),
          ...(options.title ? { title: options.title } : {}),
          projectIds: options.project,
          ...(options.context ? { userContext: options.context } : {}),
          autoSave: Boolean(options.autoSave),
          publish: Boolean(options.publish),
          allowEmpty: Boolean(options.allowEmpty),
          ...(options.stream
            ? {
                onTextDelta: (_runId, delta) => {
                  if (delta) process.stderr.write(delta);
                },
              }
            : {}),
        });
        if (options.stream) process.stderr.write("\n");
        printResult(run, formatRunHuman);
      },
    );

  cmd
    .command("draft <runId>")
    .description("查看内置 AI 生成的待审核草稿")
    .option("--raw", "直接输出纯 Markdown 草稿原文")
    .action(async (runId: string, options: { raw?: boolean }) => {
      const content = await readRunDraft(runId);
      if (options.raw) {
        process.stdout.write(content);
        return;
      }
      printResult({ runId, content }, (data) => data.content.trimEnd());
    });

  cmd
    .command("approve <runId>")
    .description("审核并保存待审核草稿（未传 --file/stdin 时直接批准当前草稿）")
    .option("--file <path>", "使用修改后的 Markdown 文件覆盖草稿并保存")
    .option("--publish", "保存后推送到飞书")
    .option("--force", "覆盖关联信息异常的既有报告")
    .action(
      async (runId: string, options: { file?: string; publish?: boolean; force?: boolean }) => {
        let content: string | undefined;
        if (options.file) {
          content = await readFile(options.file, "utf8");
        } else {
          content = await readOptionalStdin(process.stdin);
        }
        const run = await approveReportRun(runId, content, {
          publish: Boolean(options.publish),
          force: Boolean(options.force),
        });
        printResult(run, formatRunHuman);
      },
    );

  cmd
    .command("regenerate <runId>")
    .description("复用同一 Run 已采集的数据，重新调用内置 AI 生成草稿")
    .option("--stream", "将 AI 流式输出实时打印到 stderr")
    .action(async (runId: string, options: { stream?: boolean }) => {
      const run = await regenerateReportRun(runId, {
        ...(options.stream
          ? {
              onTextDelta: (delta) => {
                if (delta) process.stderr.write(delta);
              },
            }
          : {}),
      });
      if (options.stream) process.stderr.write("\n");
      printResult(run, formatRunHuman);
    });

  cmd
    .command("retry <runId>")
    .description("重试失败或发布失败的 Run")
    .option("--allow-empty", "周期无提交时允许生成空周期报告")
    .action(async (runId: string, options: { allowEmpty?: boolean }) => {
      const run = await retryReportRun(runId, { allowEmpty: Boolean(options.allowEmpty) });
      printResult(run, formatRunHuman);
    });

  cmd
    .command("cancel <runId>")
    .description("取消尚未保存的 Run（也用于预览后释放活跃槽位）")
    .action((runId: string) => {
      const run = cancelReportRun(runId);
      printResult(run, formatRunHuman);
    });

  cmd
    .command("publish <runId>")
    .description("推送指定 Run 已保存的报告到飞书，或重试 publish_failed")
    .action(async (runId: string) => {
      const run = await publishReportRun(runId);
      printResult(run, formatRunHuman);
    });

  cmd
    .command("list")
    .description("列出 ReportRun 执行记录")
    .option("--limit <n>", "最多返回条数", (v) => parseInteger(v, "limit"))
    .option("--status <status>", "按状态筛选", parseRunStatus)
    .option("--type <type>", "按报告类型筛选 (daily|weekly|monthly|custom)", parseReportType)
    .action(async (options: { limit?: number; status?: ReportRunStatus; type?: ReportType }) => {
      await maintainReportRuns();
      const runs = listReportRuns({
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
        ...(options.status ? { status: options.status } : {}),
        ...(options.type ? { reportType: options.type } : {}),
      });
      printResult({ runs }, formatRunsHuman);
    });

  cmd
    .command("show <runId>")
    .description("查看单个 ReportRun 的持久化状态与步骤详情")
    .action(async (runId: string) => {
      await maintainReportRuns();
      const run = getReportRun(runId);
      printResult(run, formatRunHuman);
    });
}
