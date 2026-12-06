import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Command } from "commander";

import { loadTasksSnapshot } from "@weekly-git-report/core";
import { ReportTaskSchema } from "@weekly-git-report/shared";
import type { ReportCadence, ReportTask, ReportTaskMode } from "@weekly-git-report/shared";
import {
  assertTaskAutomationReady,
  executeReportTask,
  registerTaskSchedule,
  saveTasksWithSchedules,
} from "@weekly-git-report/workflow";

import { formatRunHuman, formatTasksHuman } from "../utils/formatters.js";
import { printResult } from "../utils/output.js";
import {
  collectOption,
  parseInteger,
  parseReportCadence,
  parseTaskMode,
} from "../utils/parsers.js";

export interface TaskMutationOptions {
  type?: ReportCadence;
  mode?: ReportTaskMode;
  name?: string;
  hour?: number;
  minute?: number;
  project?: string[];
  context?: string;
  publish?: boolean;
  includeWeekends?: boolean;
  revision?: string;
}

export function registerTasksCommand(program: Command): void {
  const cmd = program.command("tasks").description("管理日报/周报/月报定时任务与系统调度");

  cmd
    .command("list")
    .description("列出全部报告任务")
    .action(async () => {
      const snapshot = await loadTasksSnapshot();
      printResult(snapshot, formatTasksHuman);
    });

  cmd
    .command("add")
    .description("新增报告任务（默认停用，使用 tasks enable 注册系统调度）")
    .requiredOption("--type <cadence>", "任务周期 (daily|weekly|monthly)", parseReportCadence)
    .option("--name <name>", "任务名称")
    .option("--mode <mode>", "执行模式 (draft|autoPublish)", parseTaskMode, "draft")
    .option("--hour <0-23>", "触发小时", (v) => parseInteger(v, "hour"), 18)
    .option("--minute <0-59>", "触发分钟", (v) => parseInteger(v, "minute"), 0)
    .option("--project <idOrName>", "筛选仓库（可重复）", collectOption, [])
    .option("--context <text>", "补充背景事实")
    .option("--publish", "自动保存后推送飞书")
    .option("--no-publish", "不推送飞书")
    .option("--include-weekends", "日报任务包含周末")
    .option("--exclude-weekends", "日报任务排除周末")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (options: TaskMutationOptions & { excludeWeekends?: boolean }) => {
      if (options.includeWeekends && options.excludeWeekends) {
        throw new Error("--include-weekends and --exclude-weekends cannot be used together.");
      }
      const cadence = options.type!;
      const snapshot = await loadTasksSnapshot();
      const now = new Date().toISOString();
      const task = ReportTaskSchema.parse({
        id: randomUUID(),
        name: options.name ?? defaultName(cadence),
        cadence,
        enabled: false,
        mode: options.mode ?? "draft",
        publishToFeishu: Boolean(options.publish),
        projectIds: options.project ?? [],
        ...(options.context ? { userContext: options.context } : {}),
        schedule: {
          hour: options.hour ?? 18,
          minute: options.minute ?? 0,
          includeWeekends: Boolean(options.includeWeekends),
        },
        createdAt: now,
        updatedAt: now,
      });
      const saved = await saveTasksWithSchedules(
        { version: 1, tasks: [...snapshot.document.tasks, task] },
        options.revision ?? snapshot.revision,
        cliSchedulerCommand,
      );
      printResult({ task, revision: saved.revision }, () => `Added task ${task.name} (${task.id})`);
    });

  cmd
    .command("edit <id>")
    .description("修改现有报告任务并同步系统调度")
    .option("--type <cadence>", "任务周期 (daily|weekly|monthly)", parseReportCadence)
    .option("--name <name>", "任务名称")
    .option("--mode <mode>", "执行模式 (draft|autoPublish)", parseTaskMode)
    .option("--hour <0-23>", "触发小时", (v) => parseInteger(v, "hour"))
    .option("--minute <0-59>", "触发分钟", (v) => parseInteger(v, "minute"))
    .option("--project <idOrName>", "替换仓库筛选（可重复）", collectOption, [])
    .option("--context <text>", "补充背景事实")
    .option("--publish", "自动保存后推送飞书")
    .option("--no-publish", "不推送飞书")
    .option("--include-weekends", "日报任务包含周末")
    .option("--exclude-weekends", "日报任务排除周末")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (id: string, options: TaskMutationOptions & { excludeWeekends?: boolean }) => {
      if (options.includeWeekends && options.excludeWeekends) {
        throw new Error("--include-weekends and --exclude-weekends cannot be used together.");
      }
      const snapshot = await loadTasksSnapshot();
      const current = requireTask(snapshot.document.tasks, id);
      const includeWeekends = options.includeWeekends
        ? true
        : options.excludeWeekends
          ? false
          : current.schedule.includeWeekends;
      const updated = ReportTaskSchema.parse({
        ...current,
        ...(options.name ? { name: options.name } : {}),
        ...(options.type ? { cadence: options.type } : {}),
        ...(options.mode ? { mode: options.mode } : {}),
        ...(options.publish !== undefined ? { publishToFeishu: options.publish } : {}),
        ...(options.project && options.project.length > 0 ? { projectIds: options.project } : {}),
        ...(options.context ? { userContext: options.context } : {}),
        schedule: {
          hour: options.hour ?? current.schedule.hour,
          minute: options.minute ?? current.schedule.minute,
          includeWeekends,
        },
        updatedAt: new Date().toISOString(),
      });
      const saved = await saveTasksWithSchedules(
        {
          version: 1,
          tasks: snapshot.document.tasks.map((task) => (task.id === id ? updated : task)),
        },
        options.revision ?? snapshot.revision,
        cliSchedulerCommand,
      );
      printResult(
        { task: updated, revision: saved.revision },
        () => `Updated task ${updated.name}`,
      );
    });

  cmd
    .command("remove <id>")
    .description("删除任务并移除其系统调度")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (id: string, options: { revision?: string }) => {
      const snapshot = await loadTasksSnapshot();
      requireTask(snapshot.document.tasks, id);
      const saved = await saveTasksWithSchedules(
        { version: 1, tasks: snapshot.document.tasks.filter((task) => task.id !== id) },
        options.revision ?? snapshot.revision,
        cliSchedulerCommand,
      );
      printResult({ removed: id, revision: saved.revision }, () => `Removed task ${id}`);
    });

  cmd
    .command("enable <id>")
    .description("启用任务并注册系统原生计划任务")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (id: string, options: { revision?: string }) => {
      await setTaskEnabled(id, true, options.revision);
    });

  cmd
    .command("disable <id>")
    .description("停用任务并注销系统原生计划任务")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (id: string, options: { revision?: string }) => {
      await setTaskEnabled(id, false, options.revision);
    });

  cmd
    .command("schedule <id>")
    .description("重新注册已启用任务的系统原生计划任务")
    .action(async (id: string) => {
      const task = requireTask((await loadTasksSnapshot()).document.tasks, id);
      if (!task.enabled) throw new Error("Enable the task before registering its schedule.");
      await assertTaskAutomationReady(task);
      await registerTaskSchedule(task, cliSchedulerCommand(task.id));
      printResult({ scheduled: true, taskId: id }, () => `Scheduled task ${id}`);
    });

  cmd
    .command("run <id>")
    .description("立即手动执行一次任务（使用当前周期）")
    .action(async (id: string) => {
      const run = await executeReportTask(id, "manual");
      printResult(run, formatRunHuman);
    });

  cmd
    .command("execute <id>")
    .description("系统计划任务触发入口（日报用当天，周报/月报用上一完整周期）")
    .action(async (id: string) => {
      const run = await executeReportTask(id, "scheduled");
      printResult(run, formatRunHuman);
    });
}

async function setTaskEnabled(id: string, enabled: boolean, revision?: string): Promise<void> {
  const snapshot = await loadTasksSnapshot();
  const current = requireTask(snapshot.document.tasks, id);
  const updated = ReportTaskSchema.parse({
    ...current,
    enabled,
    updatedAt: new Date().toISOString(),
  });
  const saved = await saveTasksWithSchedules(
    {
      version: 1,
      tasks: snapshot.document.tasks.map((task) => (task.id === id ? updated : task)),
    },
    revision ?? snapshot.revision,
    cliSchedulerCommand,
  );
  printResult(
    { task: updated, revision: saved.revision },
    () => `${enabled ? "Enabled" : "Disabled"} task ${updated.name}`,
  );
}

function cliSchedulerCommand(taskId: string) {
  const cliEntry = process.argv[1];
  if (!cliEntry) throw new Error("Cannot resolve the weekly CLI entry point.");
  return {
    executable: process.execPath,
    args: [path.resolve(cliEntry), "tasks", "execute", taskId],
  };
}

function requireTask(tasks: ReportTask[], id: string): ReportTask {
  const task = tasks.find((item) => item.id === id);
  if (!task) throw new Error(`Task not found: ${id}`);
  return task;
}

function defaultName(cadence: ReportTask["cadence"]): string {
  return cadence === "daily" ? "日报任务" : cadence === "weekly" ? "周报任务" : "月报任务";
}
