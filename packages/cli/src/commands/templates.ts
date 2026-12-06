import { readFile } from "node:fs/promises";
import type { Command } from "commander";

import {
  initializeSummaryTemplate,
  initializeSummaryTemplates,
  previewSummaryTemplate,
  readSummaryTemplate,
  resetSummaryTemplate,
  saveSummaryTemplate,
} from "@weekly-git-report/core";
import type { ReportType } from "@weekly-git-report/shared";
import { resolveCurrentPeriod } from "@weekly-git-report/workflow";

import { formatTemplateHuman } from "../utils/formatters.js";
import { printResult, readStdin } from "../utils/output.js";
import { parsePeriodOptions, parseReportType } from "../utils/parsers.js";

export function registerTemplatesCommand(program: Command): void {
  const cmd = program.command("templates").description("管理日报/周报/月报/自定义报告模板");

  cmd
    .command("init")
    .description("初始化缺失的默认报告模板")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType)
    .option("--all", "初始化全部四套模板")
    .action(async (options: { type?: ReportType; all?: boolean }) => {
      if (options.all && options.type) {
        throw new Error("--all cannot be combined with --type.");
      }
      if (options.all) {
        const result = await initializeSummaryTemplates();
        printResult(result, (data) => data.templates.map(formatTemplateHuman).join("\n\n---\n\n"));
        return;
      }
      const result = await initializeSummaryTemplate({ reportType: options.type ?? "weekly" });
      printResult(result, formatTemplateHuman);
    });

  cmd
    .command("read")
    .description("读取报告模板与可选周期渲染结果")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType, "weekly")
    .option("--start <YYYY-MM-DD>", "周期开始日期")
    .option("--end <YYYY-MM-DD>", "周期结束日期")
    .option("--title <title>", "自定义报告标题（用于渲染 {{reportTitle}}）")
    .action(async (options: { type: ReportType; start?: string; end?: string; title?: string }) => {
      const period = parsePeriodOptions(options.start, options.end);
      const result = await readSummaryTemplate({
        reportType: options.type,
        ...(period ? { period } : {}),
        ...(options.title ? { reportTitle: options.title } : {}),
      });
      printResult(result, formatTemplateHuman);
    });

  cmd
    .command("preview")
    .description("校验并预览未保存模板的渲染结果（不写入磁盘）")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType, "weekly")
    .option("--file <path>", "模板 Markdown 文件路径（省略时从 stdin 读取）")
    .option("--start <YYYY-MM-DD>", "预览周期开始日期")
    .option("--end <YYYY-MM-DD>", "预览周期结束日期")
    .option("--title <title>", "自定义报告标题")
    .action(
      async (options: {
        type: ReportType;
        file?: string;
        start?: string;
        end?: string;
        title?: string;
      }) => {
        const content = options.file
          ? await readFile(options.file, "utf8")
          : await readStdin(
              process.stdin,
              "Missing template content. Pass --file or pipe Markdown to stdin.",
            );
        const period =
          parsePeriodOptions(options.start, options.end) ??
          resolveCurrentPeriod(options.type === "custom" ? "weekly" : options.type);
        const renderedContent = previewSummaryTemplate({
          reportType: options.type,
          content,
          period,
          ...(options.title ? { reportTitle: options.title } : {}),
        });
        printResult({ type: options.type, period, renderedContent }, (data) =>
          data.renderedContent.trimEnd(),
        );
      },
    );

  cmd
    .command("write")
    .description("更新指定类型的报告模板")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType, "weekly")
    .option("--file <path>", "模板 Markdown 文件路径（省略时从 stdin 读取）")
    .option("--revision <revision>", "乐观并发 revision")
    .option("--force", "跳过 revision 校验强制覆盖")
    .action(
      async (options: { type: ReportType; file?: string; revision?: string; force?: boolean }) => {
        if (!options.force && !options.revision) {
          throw new Error("templates write requires --revision or --force.");
        }
        const content = options.file
          ? await readFile(options.file, "utf8")
          : await readStdin(
              process.stdin,
              "Missing template content. Pass --file or pipe Markdown to stdin.",
            );
        const result = await saveSummaryTemplate({
          content,
          reportType: options.type,
          expectedRevision: options.revision ?? null,
          force: Boolean(options.force),
        });
        printResult(result, formatTemplateHuman);
      },
    );

  cmd
    .command("reset")
    .description("将报告模板恢复为内置默认模板")
    .option("--type <type>", "报告类型 (daily|weekly|monthly|custom)", parseReportType, "weekly")
    .option("--revision <revision>", "乐观并发 revision")
    .option("--force", "跳过 revision 校验强制重置")
    .action(async (options: { type: ReportType; revision?: string; force?: boolean }) => {
      if (!options.force && !options.revision) {
        throw new Error("templates reset requires --revision or --force.");
      }
      const result = await resetSummaryTemplate({
        reportType: options.type,
        ...(options.revision ? { expectedRevision: options.revision } : {}),
        force: Boolean(options.force),
      });
      printResult(result, formatTemplateHuman);
    });
}
