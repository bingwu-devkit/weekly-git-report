import type { Command } from "commander";

import {
  deleteTrashedReportPermanently,
  listIndexedReports,
  readIndexedReport,
  restoreTrashedReport,
  trashSummaryReport,
} from "@weekly-git-report/core";
import type { RawRoleFilter, ReportKindFilter, ReportType } from "@weekly-git-report/shared";
import { publishSavedReport } from "@weekly-git-report/workflow";

import { formatReportDocumentHuman, formatReportsHuman } from "../utils/formatters.js";
import { printResult } from "../utils/output.js";
import {
  parseInteger,
  parseRawRoleFilter,
  parseReportKindFilter,
  parseReportType,
} from "../utils/parsers.js";

export interface ReportsListOptions {
  kind: ReportKindFilter;
  type?: ReportType;
  rawRole: RawRoleFilter;
  trashed?: boolean;
  start?: string;
  end?: string;
  query?: string;
  limit?: number;
}

export function registerReportsCommand(program: Command): void {
  const cmd = program.command("reports").description("浏览、阅读、推送与管理报告库及回收站");

  cmd
    .command("list")
    .description("列出并筛选报告（默认列出 Summary）")
    .option("--kind <kind>", "报告大类 (summary|raw|all)", parseReportKindFilter, "summary")
    .option("--type <type>", "Summary 类型 (daily|weekly|monthly|custom)", parseReportType)
    .option("--raw-role <role>", "Raw 角色筛选 (all|index|project)", parseRawRoleFilter, "all")
    .option("--trashed", "查看回收站中的报告")
    .option("--start <YYYY-MM-DD>", "筛选起始日期")
    .option("--end <YYYY-MM-DD>", "筛选结束日期")
    .option("--query <text>", "按标题、项目名或路径关键字搜索")
    .option("--limit <n>", "最多返回条数", (v) => parseInteger(v, "limit"))
    .action(async (options: ReportsListOptions) => {
      await runListReportsCommand(options);
    });

  cmd
    .command("read <id>")
    .description("读取指定报告内容与元数据")
    .option("--raw", "直接输出纯 Markdown 正文")
    .action(async (id: string, options: { raw?: boolean }) => {
      const report = await readIndexedReport(id);
      if (options.raw) {
        process.stdout.write(report.content);
        return;
      }
      printResult(report, formatReportDocumentHuman);
    });

  cmd
    .command("publish <id>")
    .description("推送已保存且通过 Sidecar 完整性校验的 Summary 报告到飞书")
    .action(async (id: string) => {
      const result = await publishSavedReport(id);
      printResult(result, (data) => `Published report ${data.reportId} to Feishu.`);
    });

  cmd
    .command("trash <id>")
    .description("将 Summary 报告移入回收站")
    .action(async (id: string) => {
      const trashed = await trashSummaryReport(id);
      printResult(
        { trashed: true, report: trashed },
        (data) => `Moved to trash: ${data.report.id}`,
      );
    });

  cmd
    .command("restore <id>")
    .description("从回收站恢复报告")
    .action(async (id: string) => {
      const restored = await restoreTrashedReport(id);
      printResult(
        { restored: true, id: restored.restoredId },
        (data) => `Restored report: ${data.id}`,
      );
    });

  cmd
    .command("delete <id>")
    .description("永久删除回收站中的报告（不可恢复）")
    .option("--yes", "确认永久删除")
    .action(async (id: string, options: { yes?: boolean }) => {
      if (!options.yes) {
        throw new Error("Permanent deletion requires --yes.");
      }
      await deleteTrashedReportPermanently(id);
      printResult({ deleted: true, id }, (data) => `Permanently deleted: ${data.id}`);
    });
}

export async function runListReportsCommand(
  options: Partial<ReportsListOptions> = {},
): Promise<void> {
  const reports = await listIndexedReports({
    trashed: Boolean(options.trashed),
    filter: {
      kind: options.trashed ? "summary" : (options.kind ?? "summary"),
      ...(options.type ? { reportType: options.type } : {}),
      rawRole: options.rawRole ?? "all",
      ...(options.start ? { start: options.start } : {}),
      ...(options.end ? { end: options.end } : {}),
      ...(options.query ? { query: options.query } : {}),
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
    },
  });
  printResult({ reports }, formatReportsHuman);
}
