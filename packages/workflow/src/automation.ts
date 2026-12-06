import {
  getAiConfigurationStatus,
  getFeishuConfigurationStatus,
  loadOptionalAiConfig,
  loadOptionalFeishuConfig,
  loadTasksSnapshot,
  saveAiConfig,
  saveFeishuConfig,
  saveTasksIfRevision,
} from "@weekly-git-report/core";
import { TasksDocumentSchema } from "@weekly-git-report/shared";
import type {
  AiProvider,
  ReportRun,
  ReportTask,
  SecretConfigurationStatus,
  TasksDocument,
} from "@weekly-git-report/shared";

import { testAiConfiguration } from "./ai.js";
import { testFeishuConfiguration } from "./feishu.js";
import {
  generateBuiltInRun,
  prepareReportRun,
  resolveCurrentPeriod,
  resolveScheduledTaskPeriod,
} from "./report-run.js";
import { registerTaskSchedule, unregisterTaskSchedule } from "./scheduler.js";
import type { SchedulerCommand } from "./scheduler.js";

export interface TestAiResult {
  provider: AiProvider;
  model: string;
  testedAt: string;
  status: SecretConfigurationStatus;
}

export interface TestFeishuResult {
  testedAt: string;
  status: SecretConfigurationStatus;
}

export async function testAndSaveAiConfiguration(): Promise<TestAiResult> {
  const config = await loadOptionalAiConfig();
  if (!config) throw new Error("请先配置 AI。");
  const { testedAt: _testedAt, ...untested } = config;
  if (config.testedAt) await saveAiConfig(untested);
  const result = await testAiConfiguration(untested);
  const testedAt = new Date().toISOString();
  await saveAiConfig({ ...untested, testedAt });
  return {
    provider: result.provider,
    model: result.model,
    testedAt,
    status: await getAiConfigurationStatus(),
  };
}

export async function testAndSaveFeishuConfiguration(): Promise<TestFeishuResult> {
  const config = await loadOptionalFeishuConfig();
  if (!config) throw new Error("请先配置飞书机器人。");
  const { testedAt: _testedAt, ...untested } = config;
  if (config.testedAt) await saveFeishuConfig(untested);
  await testFeishuConfiguration(untested);
  const testedAt = new Date().toISOString();
  await saveFeishuConfig({ ...untested, testedAt });
  return {
    testedAt,
    status: await getFeishuConfigurationStatus(),
  };
}

export async function assertTaskAutomationReady(task: ReportTask): Promise<void> {
  const ai = await loadOptionalAiConfig();
  if (!ai) throw new Error("请先配置 AI 服务。");
  if (task.mode === "autoPublish" && task.publishToFeishu) {
    const feishu = await loadOptionalFeishuConfig();
    if (!feishu?.testedAt) throw new Error("飞书配置必须先测试成功。");
  }
}

export async function saveTasksWithSchedules(
  document: unknown,
  expectedRevision: string | null,
  buildCommand: (taskId: string) => SchedulerCommand,
): Promise<{ document: TasksDocument; revision: string | null }> {
  const current = await loadTasksSnapshot();
  const parsed = TasksDocumentSchema.parse(document);
  for (const task of parsed.tasks.filter((item) => item.enabled)) {
    await assertTaskAutomationReady(task);
  }
  const snapshot = await saveTasksIfRevision(parsed, expectedRevision);
  try {
    await syncTaskSchedules(current.document.tasks, parsed.tasks, buildCommand);
  } catch (error) {
    try {
      await saveTasksIfRevision(current.document, snapshot.revision);
      await syncTaskSchedules(parsed.tasks, current.document.tasks, buildCommand);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "任务调度失败，且自动回滚未能完整恢复。", {
        cause: rollbackError,
      });
    }
    throw error;
  }
  return { document: snapshot.document, revision: snapshot.revision };
}

export async function syncTaskSchedules(
  previousTasks: ReportTask[],
  nextTasks: ReportTask[],
  buildCommand: (taskId: string) => SchedulerCommand,
): Promise<void> {
  const nextIds = new Set(nextTasks.map((task) => task.id));
  for (const previous of previousTasks) {
    if (!nextIds.has(previous.id) || !nextTasks.find((task) => task.id === previous.id)?.enabled) {
      await unregisterTaskSchedule(previous.id);
    }
  }
  for (const task of nextTasks.filter((item) => item.enabled)) {
    await registerTaskSchedule(task, buildCommand(task.id));
  }
}

export async function executeReportTask(
  id: string,
  trigger: "manual" | "scheduled" = "manual",
): Promise<ReportRun> {
  const task = (await loadTasksSnapshot()).document.tasks.find((item) => item.id === id);
  if (!task) throw new Error(`任务不存在：${id}`);
  if (trigger === "scheduled" && !task.enabled) throw new Error("定时任务已停用。");
  await assertTaskAutomationReady(task);
  const prepared = await prepareReportRun({
    reportType: task.cadence,
    period:
      trigger === "manual"
        ? resolveCurrentPeriod(task.cadence)
        : resolveScheduledTaskPeriod(task.cadence, new Date(), task.schedule.includeWeekends),
    generator: "builtin-ai",
    trigger,
    task,
  });
  return generateBuiltInRun(prepared.run.id, {
    autoSave: task.mode === "autoPublish",
    publish: task.mode === "autoPublish" && task.publishToFeishu,
  });
}
