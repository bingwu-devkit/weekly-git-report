import type { Command } from "commander";

import { getWorkspaceOverview, runWorkspaceDiagnostics } from "@weekly-git-report/workflow";

import { formatDiagnosticsHuman, formatOverviewHuman } from "../utils/formatters.js";
import { printResult } from "../utils/output.js";

export function registerOverviewAndDoctorCommands(program: Command): void {
  program
    .command("overview")
    .description("显示工作区总览、仓库/报告/任务/Run 计数和核心诊断")
    .action(async () => {
      await runOverviewCommand();
    });

  program
    .command("doctor")
    .description("深度检查 Git、配置、工作区目录、模板、仓库和报告关联信息")
    .action(async () => {
      await runDoctorCommand();
    });
}

export async function runOverviewCommand(): Promise<void> {
  const overview = await getWorkspaceOverview();
  printResult(overview, formatOverviewHuman);
}

export async function runDoctorCommand(): Promise<void> {
  const diagnostics = await runWorkspaceDiagnostics({ deep: true });
  const checks = diagnostics.map((item) => ({
    id: item.id,
    check: item.id,
    label: item.label,
    status: item.status,
    ok: item.status !== "error",
    message: item.message,
  }));
  const ok = checks.every((check) => check.ok);
  printResult({ ok, checks }, () => formatDiagnosticsHuman(diagnostics));
  if (!ok) process.exitCode = 1;
}
