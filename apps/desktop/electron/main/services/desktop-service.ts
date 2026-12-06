import { access, readFile } from "node:fs/promises";
import path from "node:path";

import {
  ConfigNotFoundError,
  ProjectsIndexNotFoundError,
  clearAiConfigurationStatus,
  clearFeishuConfigurationStatus,
  deleteTrashedReportPermanently,
  ensureWorkspace,
  getAiConfigurationStatus,
  getDefaultRepositoryPath,
  getFeishuConfigurationStatus,
  getIndexedReportAbsolutePath,
  getInitializationDefaults,
  getRepositoriesRuntimeState,
  getRepositoryId,
  getRepositoryName,
  getWorkDir,
  importRepositoryProjects,
  initializeWorkspaceConfig,
  inspectRemoteRepository,
  listIndexedReports,
  loadConfig,
  loadConfigSnapshot,
  loadOptionalAiConfig,
  loadOptionalConfig,
  loadOptionalFeishuConfig,
  loadOptionalProjects,
  loadProjectsIndex,
  loadProjectsIndexSnapshot,
  loadTasksSnapshot,
  maskApiKey,
  maskSecretSuffix,
  maskWebhookUrl,
  previewSummaryTemplate,
  readIndexedReport,
  readSummaryTemplate,
  removeRepositoryProject,
  resetSummaryTemplate,
  restoreTrashedReport,
  saveRepositoryProject,
  saveSummaryTemplate,
  scanRepositoryFolder,
  setRepositoryEnabled,
  syncRepositories,
  trashSummaryReport,
  updateAiConfiguration,
  updateFeishuConfiguration,
  updateWorkspaceConfig,
  writeJsonAtomic,
} from "@weekly-git-report/core";
import { REPORT_TYPES, RepositoryProjectSchema } from "@weekly-git-report/shared";
import type {
  AiConfigurationUpdate,
  Config,
  DiagnosticCheck,
  FeishuConfigurationUpdate,
  Period,
  ReportDocument,
  ReportRun,
  ReportType,
  RepositoryFolderScanResult,
  RepositoryRuntimeState,
  SecretConfigurationStatus,
} from "@weekly-git-report/shared";
import {
  approveReportRun,
  cancelReportRun,
  checkGitDiagnostic,
  executeReportTask,
  generateManualReport,
  getReportRun,
  getReportRunCounts,
  getWorkspaceOverview,
  listReportRuns,
  publishReportRun,
  publishSavedReport,
  readRunDraft,
  regenerateReportRun,
  retryReportRun,
  runWorkspaceDiagnostics,
  saveTasksWithSchedules,
  testAndSaveAiConfiguration,
  testAndSaveFeishuConfiguration,
} from "@weekly-git-report/workflow";

import type {
  ConfigInitializationDefaults,
  ConfigState,
  DesktopOverview,
  GenerateReportRequest,
  ImportRepositoriesRequest,
  ImportRepositoriesResult,
  OnboardingState,
  ProjectsState,
  RemoteRepositoryDetails,
  ReportFile,
  RepositorySyncResult,
  SaveRepositoryRequest,
  SecretRevealResult,
  SummaryTemplatePreviewRequest,
  SummaryTemplateResetRequest,
  SummaryTemplateSaveRequest,
  TasksState,
} from "../../../shared/ipc.js";

export { loadOptionalConfig, loadOptionalProjects, maskApiKey, maskSecretSuffix, maskWebhookUrl };

const ONBOARDING_VERSION = 1 as const;
const ONBOARDING_FILE_NAME = "desktop-onboarding.json";

interface OnboardingProgress {
  version: typeof ONBOARDING_VERSION;
  completedAt?: string;
  firstRunId?: string;
  aiSkippedAt?: string;
}

export async function getDesktopOverview(): Promise<DesktopOverview> {
  return getWorkspaceOverview();
}

export async function getDesktopOnboardingState(): Promise<OnboardingState> {
  const progress = await loadOnboardingProgress();
  const [configState, projects, ai, feishu, git] = await Promise.all([
    getConfigState(),
    loadOptionalProjects(),
    loadOptionalAiConfig(),
    loadOptionalFeishuConfig(),
    checkGitDiagnostic(),
  ]);
  const enabledRepositoryCount = projects.filter((project) => project.enabled).length;
  const templateChecks = configState.config
    ? await Promise.all(
        REPORT_TYPES.map(async (reportType) => {
          try {
            await readSummaryTemplate({ reportType });
            return true;
          } catch {
            return false;
          }
        }),
      )
    : REPORT_TYPES.map(() => false);
  const templateTypesReady = REPORT_TYPES.filter((_, index) => templateChecks[index]);
  const firstRun = progress.firstRunId ? loadOptionalDesktopRun(progress.firstRunId) : undefined;
  const firstReportReady = Boolean(
    firstRun?.summaryPath &&
    ["succeeded", "publish_failed"].includes(firstRun.status) &&
    (await fileExists(firstRun.summaryPath)),
  );
  return {
    ...progress,
    ...(firstRun ? { firstRun } : {}),
    readiness: {
      gitReady: git.status === "ok",
      configReady: Boolean(configState.config && configState.revision),
      workspaceReady: Boolean(configState.config && !configState.workspaceError),
      repositoryReady: enabledRepositoryCount > 0,
      enabledRepositoryCount,
      aiReady: Boolean(ai),
      aiTested: Boolean(ai?.testedAt),
      aiSkipped: Boolean(progress.aiSkippedAt),
      templatesReady: templateTypesReady.length === REPORT_TYPES.length,
      templateTypesReady,
      feishuReady: Boolean(feishu?.testedAt),
      firstReportReady,
    },
  };
}

export async function rememberDesktopOnboardingRun(runId: string | null): Promise<OnboardingState> {
  const current = await loadOnboardingProgress();
  await saveOnboardingProgress({
    ...current,
    ...(runId ? { firstRunId: runId } : { firstRunId: undefined }),
  });
  return getDesktopOnboardingState();
}

export async function completeDesktopOnboarding(runId: string): Promise<OnboardingState> {
  const run = getDesktopRun(runId);
  if (!run.summaryPath || !["succeeded", "publish_failed"].includes(run.status)) {
    throw new Error("第一份报告尚未审核并保存，不能完成初始化。");
  }
  const readiness = (await getDesktopOnboardingState()).readiness;
  if (
    !readiness.gitReady ||
    !readiness.configReady ||
    !readiness.workspaceReady ||
    !readiness.repositoryReady ||
    !readiness.aiReady ||
    !readiness.templatesReady
  ) {
    throw new Error("Git、基础配置、仓库、AI 和报告模板尚未全部就绪。");
  }
  await saveOnboardingProgress({
    version: ONBOARDING_VERSION,
    firstRunId: runId,
    completedAt: new Date().toISOString(),
  });
  return getDesktopOnboardingState();
}

export async function skipDesktopOnboardingAi(): Promise<OnboardingState> {
  const state = await getDesktopOnboardingState();
  const readiness = state.readiness;
  if (
    !readiness.gitReady ||
    !readiness.configReady ||
    !readiness.workspaceReady ||
    !readiness.repositoryReady ||
    !readiness.templatesReady
  ) {
    throw new Error("请先完成基础配置、仓库和报告模板初始化。 ");
  }
  const current = await loadOnboardingProgress();
  const now = new Date().toISOString();
  await saveOnboardingProgress({
    ...current,
    aiSkippedAt: now,
    completedAt: current.completedAt ?? now,
  });
  return getDesktopOnboardingState();
}

export async function getDesktopAiStatus(): Promise<SecretConfigurationStatus> {
  return getAiConfigurationStatus();
}

export async function revealDesktopAi(): Promise<SecretRevealResult> {
  const config = await loadOptionalAiConfig();
  if (!config) throw new Error("请先配置 AI。 ");
  return { value: config.apiKey };
}

export async function configureDesktopAi(input: AiConfigurationUpdate) {
  const status = await updateAiConfiguration(input);
  const progress = await loadOnboardingProgress();
  if (progress.aiSkippedAt) {
    const { aiSkippedAt: _aiSkippedAt, ...nextProgress } = progress;
    await saveOnboardingProgress(nextProgress);
  }
  return status;
}

export async function testDesktopAi(): Promise<SecretConfigurationStatus> {
  return (await testAndSaveAiConfiguration()).status;
}

export async function clearDesktopAi(): Promise<SecretConfigurationStatus> {
  return clearAiConfigurationStatus();
}

export async function getDesktopFeishuStatus(): Promise<SecretConfigurationStatus> {
  return getFeishuConfigurationStatus();
}

export async function revealDesktopFeishu(
  field: "webhookUrl" | "signingSecret",
): Promise<SecretRevealResult> {
  const config = await loadOptionalFeishuConfig();
  if (!config) throw new Error("请先配置飞书机器人。 ");
  if (field === "webhookUrl") return { value: config.webhookUrl };
  if (!config.signingSecret) throw new Error("尚未配置飞书签名密钥。 ");
  return { value: config.signingSecret };
}

export async function configureDesktopFeishu(input: FeishuConfigurationUpdate) {
  return updateFeishuConfiguration(input);
}

export async function testDesktopFeishu(): Promise<SecretConfigurationStatus> {
  return (await testAndSaveFeishuConfiguration()).status;
}

export async function clearDesktopFeishu(): Promise<SecretConfigurationStatus> {
  return clearFeishuConfigurationStatus();
}

export async function getDesktopTasksState(): Promise<TasksState> {
  const snapshot = await loadTasksSnapshot();
  return { document: snapshot.document, revision: snapshot.revision };
}

export async function saveDesktopTasks(
  document: unknown,
  expectedRevision: string | null,
): Promise<TasksState> {
  return saveTasksWithSchedules(document, expectedRevision, desktopSchedulerCommand);
}

function desktopSchedulerCommand(taskId: string) {
  const developmentEntry =
    process.defaultApp && process.argv[1] ? path.resolve(process.argv[1]) : null;
  return {
    executable: process.execPath,
    args: [...(developmentEntry ? [developmentEntry] : []), "--run-task", taskId],
  };
}

export async function runDesktopTask(
  id: string,
  trigger: "manual" | "scheduled" = "manual",
): Promise<ReportRun> {
  return executeReportTask(id, trigger);
}

export function listDesktopRuns(limit?: number): ReportRun[] {
  return listReportRuns(limit);
}

export function hasActiveDesktopRuns(): boolean {
  const counts = getReportRunCounts();
  return ["queued", "collecting", "generating", "saving", "publishing"].some((status) =>
    Boolean(counts[status as keyof typeof counts]),
  );
}

export function getDesktopRun(id: string): ReportRun {
  return getReportRun(id);
}

export async function readDesktopRunDraft(id: string): Promise<string> {
  return readRunDraft(id);
}

export async function generateDesktopReport(
  request: GenerateReportRequest,
  onTextDelta: (runId: string, delta: string) => void,
): Promise<ReportRun> {
  return generateManualReport({
    reportType: request.reportType,
    ...(request.templateType ? { templateType: request.templateType } : {}),
    period: request.period,
    ...(request.reportId ? { reportId: request.reportId } : {}),
    ...(request.title ? { title: request.title } : {}),
    projectIds: request.projectIds,
    userContext: request.userContext,
    onRunCreated: (runId) => onTextDelta(runId, ""),
    onTextDelta,
  });
}

export async function approveDesktopRun(
  id: string,
  content: string,
  publish = false,
  force = false,
) {
  return approveReportRun(id, content, { publish, force });
}

export function cancelDesktopRun(id: string) {
  return cancelReportRun(id);
}

export function retryDesktopRun(id: string, allowEmpty = false) {
  return retryReportRun(id, { allowEmpty });
}

export function regenerateDesktopRun(
  id: string,
  onTextDelta: (runId: string, delta: string) => void,
) {
  return regenerateReportRun(id, {
    onTextDelta: (delta) => onTextDelta(id, delta),
  });
}

export function publishDesktopRun(id: string) {
  return publishReportRun(id);
}

export function cancelActiveManualRuns(): void {
  for (const run of listReportRuns(200)) {
    if (run.trigger === "manual" && ["queued", "collecting", "generating"].includes(run.status)) {
      cancelReportRun(run.id);
    }
  }
}

export async function publishDesktopReport(id: string): Promise<void> {
  await publishSavedReport(id);
}

export async function getConfigState(): Promise<ConfigState> {
  try {
    const snapshot = await loadConfigSnapshot();
    try {
      await ensureWorkspace(snapshot.config);
      return { config: snapshot.config, revision: snapshot.revision };
    } catch (error) {
      return {
        config: snapshot.config,
        revision: snapshot.revision,
        workspaceError: getErrorMessage(error),
      };
    }
  } catch (error) {
    if (error instanceof ConfigNotFoundError) return { config: null, revision: null };
    throw error;
  }
}

export async function getConfigInitializationDefaults(): Promise<ConfigInitializationDefaults> {
  return getInitializationDefaults();
}

export async function initializeDesktopConfig(input: Config): Promise<ConfigState> {
  return initializeWorkspaceConfig(input);
}

export async function ensureDesktopWorkspace(config: Config): Promise<void> {
  await ensureWorkspace(config);
}

export async function saveDesktopConfig(
  input: Config,
  expectedRevision: string,
): Promise<ConfigState> {
  return updateWorkspaceConfig(input, { expectedRevision, allowCacheRootChange: false });
}

export async function getDesktopSummaryTemplate(
  reportType: ReportType,
  period?: Period,
  reportTitle?: string,
) {
  return readSummaryTemplate({
    reportType,
    ...(period ? { period } : {}),
    ...(reportTitle ? { reportTitle } : {}),
  });
}

export function previewDesktopSummaryTemplate(request: SummaryTemplatePreviewRequest): string {
  return previewSummaryTemplate(request);
}

export async function saveDesktopSummaryTemplate(request: SummaryTemplateSaveRequest) {
  return saveSummaryTemplate({
    content: request.content,
    reportType: request.reportType,
    expectedRevision: request.expectedRevision,
    ...(request.period ? { period: request.period } : {}),
  });
}

export async function resetDesktopSummaryTemplate(request: SummaryTemplateResetRequest) {
  return resetSummaryTemplate({
    reportType: request.reportType,
    expectedRevision: request.expectedRevision,
    ...(request.period ? { period: request.period } : {}),
  });
}

export async function getProjectsState(): Promise<ProjectsState> {
  try {
    const snapshot = await loadProjectsIndexSnapshot();
    return { projects: snapshot.index.projects, revision: snapshot.revision };
  } catch (error) {
    if (error instanceof ProjectsIndexNotFoundError) return { projects: [], revision: null };
    throw error;
  }
}

export async function getProjectsRuntimeState(): Promise<RepositoryRuntimeState[]> {
  return getRepositoriesRuntimeState(await loadOptionalProjects());
}

export async function scanDesktopRepositoryFolder(
  folder: string,
): Promise<RepositoryFolderScanResult> {
  return scanRepositoryFolder(folder);
}

export async function inspectRepository(url: string): Promise<RemoteRepositoryDetails> {
  const config = await loadConfig();
  const remote = await inspectRemoteRepository(url, { timeoutMs: 30_000 });
  if (remote.branches.length === 0) throw new Error("远程仓库没有可用分支。");
  return {
    ...remote,
    suggestedId: getRepositoryId(url),
    suggestedName: getRepositoryName(url),
    suggestedLocalPath: getDefaultRepositoryPath(config, url),
  };
}

export async function importDesktopRepositories(
  request: ImportRepositoriesRequest,
): Promise<ImportRepositoriesResult> {
  const result = await importRepositoryProjects({
    projects: request.projects,
    expectedRevision: request.expectedRevision,
  });
  return {
    state: { projects: result.snapshot.index.projects, revision: result.snapshot.revision },
    added: result.added.map((project) => project.id),
    errors: result.errors,
  };
}

export async function saveDesktopRepository(
  request: SaveRepositoryRequest,
): Promise<ProjectsState> {
  const project = RepositoryProjectSchema.parse(request.project);
  const snapshot = await saveRepositoryProject({
    project,
    currentId: request.currentId,
    expectedRevision: request.expectedRevision,
  });
  return { projects: snapshot.index.projects, revision: snapshot.revision };
}

export async function setDesktopRepositoryEnabled(
  id: string,
  enabled: boolean,
  expectedRevision: string,
): Promise<ProjectsState> {
  const snapshot = await setRepositoryEnabled(id, enabled, expectedRevision);
  return { projects: snapshot.index.projects, revision: snapshot.revision };
}

export async function syncDesktopRepositories(ids?: string[]): Promise<RepositorySyncResult> {
  const projects = (await loadProjectsIndex()).projects;
  const selected = ids?.length
    ? projects.filter((project) => ids.includes(project.id))
    : projects.filter((project) => project.enabled);
  if (selected.length === 0) throw new Error("没有可同步的仓库。");
  const result = await syncRepositories(selected);
  return {
    synced: result.projects.map((project) => project.id),
    errors: result.errors,
    runtime: await getRepositoriesRuntimeState(selected),
  };
}

export async function removeDesktopRepository(
  id: string,
  deleteCache: boolean,
  expectedRevision: string,
): Promise<ProjectsState> {
  const config = await loadConfig();
  const snapshot = await removeRepositoryProject({
    id,
    deleteCache,
    expectedRevision,
    config,
  });
  return { projects: snapshot.index.projects, revision: snapshot.revision };
}

export async function getDiagnostics(): Promise<DiagnosticCheck[]> {
  return runWorkspaceDiagnostics({ deep: false });
}

export async function listReportFiles(config?: Config, trashed = false): Promise<ReportFile[]> {
  return listIndexedReports({ config, trashed });
}

export async function readReportFile(id: string): Promise<ReportDocument> {
  return readIndexedReport(id);
}

export async function getReportAbsolutePath(id: string): Promise<string> {
  return getIndexedReportAbsolutePath(id);
}

export async function trashDesktopReport(id: string): Promise<void> {
  await trashSummaryReport(id);
}

export async function restoreDesktopReport(id: string): Promise<void> {
  await restoreTrashedReport(id);
}

export async function deleteDesktopReportPermanently(id: string): Promise<void> {
  await deleteTrashedReportPermanently(id);
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

async function loadOnboardingProgress(): Promise<OnboardingProgress> {
  try {
    const value: unknown = JSON.parse(
      await readFile(path.join(getWorkDir(), ONBOARDING_FILE_NAME), "utf8"),
    );
    if (!value || typeof value !== "object") throw new Error("桌面初始化状态无效。");
    const record = value as Record<string, unknown>;
    if (record.version !== ONBOARDING_VERSION) throw new Error("桌面初始化状态版本无效。");
    if (record.completedAt !== undefined && typeof record.completedAt !== "string") {
      throw new Error("桌面初始化完成时间无效。");
    }
    if (record.firstRunId !== undefined && typeof record.firstRunId !== "string") {
      throw new Error("桌面初始化运行记录无效。");
    }
    if (record.aiSkippedAt !== undefined && typeof record.aiSkippedAt !== "string") {
      throw new Error("AI 跳过状态无效。");
    }
    return {
      version: ONBOARDING_VERSION,
      ...(typeof record.completedAt === "string" ? { completedAt: record.completedAt } : {}),
      ...(typeof record.firstRunId === "string" ? { firstRunId: record.firstRunId } : {}),
      ...(typeof record.aiSkippedAt === "string" ? { aiSkippedAt: record.aiSkippedAt } : {}),
    };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { version: ONBOARDING_VERSION };
    }
    throw error;
  }
}

async function saveOnboardingProgress(progress: OnboardingProgress): Promise<void> {
  await writeJsonAtomic(path.join(getWorkDir(), ONBOARDING_FILE_NAME), progress);
}

function loadOptionalDesktopRun(runId: string): ReportRun | undefined {
  try {
    return getDesktopRun(runId);
  } catch {
    return undefined;
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
