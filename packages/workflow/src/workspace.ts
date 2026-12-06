import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";

import {
  ConfigNotFoundError,
  ProjectsIndexNotFoundError,
  assertWorkspaceDirectories,
  ensureWorkspace,
  getConfigFilePath,
  getOutputRoot,
  getProjectsFilePath,
  getRepositoriesRuntimeState,
  getSummaryTemplateFilePath,
  inspectSummaryMetadata,
  listIndexedReports,
  loadConfig,
  loadOptionalAiConfig,
  loadOptionalConfig,
  loadOptionalFeishuConfig,
  loadOptionalProjects,
  loadProjectsIndex,
  loadTasksSnapshot,
  normalizeAbsolutePath,
  normalizeRepositoryUrl,
  parseSummaryIdentity,
  readIndexedReport,
  runGit,
  tryRunGit,
  validateSummaryTemplate,
} from "@weekly-git-report/core";
import {
  ListReportsInputSchema,
  REPORT_TYPES,
  SUMMARY_DIR_NAME,
  SUMMARY_METADATA_SUFFIX,
} from "@weekly-git-report/shared";
import type {
  Config,
  DiagnosticCheck,
  IndexedReportFile,
  ReportDocument,
  SanitizedProjectSummary,
  WorkspaceOverview,
} from "@weekly-git-report/shared";

import { getReportRunCounts, maintainReportRuns } from "./report-run.js";

export async function runWorkspaceDiagnostics(
  options: { deep?: boolean } = {},
): Promise<DiagnosticCheck[]> {
  const [git, configCheck, projectsCheck] = await Promise.all([
    checkGit(),
    checkJsonFile("config", "全局配置", getConfigFilePath(), loadConfig),
    checkJsonFile("projects", "仓库配置", getProjectsFilePath(), loadProjectsIndex),
  ]);
  const loadedConfig = await loadOptionalConfig();
  const output = await checkOutputRoot(loadedConfig);

  if (!options.deep) {
    return [git, configCheck, projectsCheck, output];
  }

  const checks: DiagnosticCheck[] = [git, configCheck];

  if (loadedConfig) {
    try {
      assertWorkspaceDirectories(loadedConfig);
      checks.push({
        id: "workspace",
        label: "工作区目录",
        status: "ok",
        message: `${loadedConfig.outputRoot} / ${loadedConfig.repositoryCacheRoot}`,
      });
    } catch (error) {
      checks.push({
        id: "workspace",
        label: "工作区目录",
        status: "error",
        message: getErrorMessage(error),
      });
    }
  }

  checks.push(output);

  for (const reportType of REPORT_TYPES) {
    const templateFile = getSummaryTemplateFilePath(reportType);
    try {
      validateSummaryTemplate(await readFile(templateFile, "utf8"), reportType);
      checks.push({
        id: `template:${reportType}`,
        label: `模板 (${reportType})`,
        status: "ok",
        message: templateFile,
      });
    } catch (error) {
      checks.push({
        id: `template:${reportType}`,
        label: `模板 (${reportType})`,
        status: "error",
        message: getErrorMessage(error),
      });
    }
  }

  if (loadedConfig) {
    checks.push(...(await checkSummaryMetadata(getOutputRoot(loadedConfig.outputRoot))));
  }

  try {
    const projectsIndex = await loadProjectsIndex();
    const paths = projectsIndex.projects.map((project) =>
      normalizeAbsolutePath(project.localPath).toLowerCase(),
    );
    const duplicatePaths = paths.filter((value, pathIndex) => paths.indexOf(value) !== pathIndex);
    checks.push({
      id: "projects",
      label: "仓库配置",
      status: duplicatePaths.length === 0 ? "ok" : "error",
      message: `${projectsIndex.projects.length} repositories${duplicatePaths.length ? ", duplicate local paths found" : ""}`,
    });
    for (const project of projectsIndex.projects) {
      const remote = await tryRunGit(["remote", "get-url", "origin"], project.localPath);
      const ok =
        Boolean(remote) &&
        normalizeRepositoryUrl(remote ?? "") === normalizeRepositoryUrl(project.url);
      checks.push({
        id: `repository:${project.name}`,
        label: `仓库 (${project.name})`,
        status: ok ? "ok" : "error",
        message: ok
          ? `${project.localPath} (${project.branch})`
          : "Local repository missing or origin does not match",
      });
    }
  } catch (error) {
    checks.push({
      id: "projects",
      label: "仓库配置",
      status: "error",
      message: getErrorMessage(error),
    });
  }

  const [ai, feishu, tasks] = await Promise.all([
    loadOptionalAiConfig(),
    loadOptionalFeishuConfig(),
    loadTasksSnapshot(),
  ]);
  checks.push({
    id: "ai",
    label: "内置 AI",
    status: ai ? "ok" : "warning",
    message: ai
      ? `${ai.provider} / ${ai.model}${ai.testedAt ? " (已测试)" : " (未测试)"}`
      : "未配置（外部 Agent 报告不受影响）",
  });
  checks.push({
    id: "feishu",
    label: "飞书机器人",
    status: feishu?.testedAt ? "ok" : "warning",
    message: feishu
      ? feishu.testedAt
        ? `已配置并测试通过 (${feishu.testedAt})`
        : "已配置但尚未测试连接"
      : "未配置",
  });
  const enabledTasks = tasks.document.tasks.filter((task) => task.enabled).length;
  checks.push({
    id: "tasks",
    label: "定时任务",
    status: "ok",
    message: `${enabledTasks}/${tasks.document.tasks.length} enabled`,
  });

  return checks;
}

export async function getWorkspaceOverview(): Promise<WorkspaceOverview> {
  await maintainReportRuns();
  const config = await loadOptionalConfig();
  let workspaceError: string | undefined;
  if (config) {
    try {
      await ensureWorkspace(config);
    } catch (error) {
      workspaceError = getErrorMessage(error);
    }
  }
  const [projects, diagnostics] = await Promise.all([
    loadOptionalProjects(),
    runWorkspaceDiagnostics({ deep: false }),
  ]);
  if (workspaceError) {
    diagnostics.unshift({
      id: "workspace",
      label: "工作区初始化",
      status: "error",
      message: workspaceError,
    });
  }
  const tasks = await loadTasksSnapshot();
  const reports = config ? await listIndexedReports({ config }) : [];

  return {
    initialized: config !== null,
    config,
    projectCount: projects.length,
    enabledProjectCount: projects.filter((project) => project.enabled).length,
    reportCount: reports.length,
    enabledTaskCount: tasks.document.tasks.filter((task) => task.enabled).length,
    runCounts: getReportRunCounts(),
    diagnostics,
  };
}

export async function getSanitizedWorkspaceOverview() {
  const overview = await getWorkspaceOverview();
  const [ai, feishu, summaryReports] = await Promise.all([
    loadOptionalAiConfig(),
    loadOptionalFeishuConfig(),
    overview.config
      ? listIndexedReports({ config: overview.config, filter: { kind: "summary" } })
      : Promise.resolve([]),
  ]);

  return {
    initialized: overview.initialized,
    identityCount: overview.config?.identities.length ?? 0,
    ...(overview.config ? { includeEmptyProjects: overview.config.includeEmptyProjects } : {}),
    projectCount: overview.projectCount,
    enabledProjectCount: overview.enabledProjectCount,
    reportCount: summaryReports.length,
    enabledTaskCount: overview.enabledTaskCount,
    aiConfigured: Boolean(ai),
    aiTested: Boolean(ai?.testedAt),
    feishuConfigured: Boolean(feishu),
    feishuTested: Boolean(feishu?.testedAt),
    runCounts: overview.runCounts,
    diagnostics: overview.diagnostics.map((item) => ({
      id: item.id,
      label: item.label,
      status: item.status,
    })),
  };
}

export async function listSanitizedProjects(): Promise<{
  projects: SanitizedProjectSummary[];
}> {
  const index = await loadProjectsIndex();
  const runtime = await getRepositoriesRuntimeState(index.projects);
  const runtimeById = new Map(runtime.map((state) => [state.projectId, state]));

  return {
    projects: index.projects.map((project) => {
      const state = runtimeById.get(project.id);
      return {
        id: project.id,
        name: project.name,
        branch: project.branch,
        enabled: project.enabled,
        ...(state
          ? {
              runtime: {
                projectId: state.projectId,
                status: state.status,
                latestCommit: state.latestCommit
                  ? {
                      hash: state.latestCommit.hash,
                      subject: state.latestCommit.subject,
                      authorName: state.latestCommit.authorName,
                      committedAt: state.latestCommit.committedAt,
                    }
                  : null,
                ...(state.message ? { message: state.message } : {}),
              },
            }
          : {}),
      };
    }),
  };
}

export async function listSanitizedReports(input: unknown): Promise<{
  reports: IndexedReportFile[];
}> {
  const args = ListReportsInputSchema.parse(input ?? {});
  const reports = await listIndexedReports({
    filter: {
      kind: "summary",
      reportType: args.reportType,
      start: args.start,
      end: args.end,
      query: args.query,
      limit: args.limit,
    },
  });
  return { reports };
}

export async function readSanitizedReport(reportId: string): Promise<ReportDocument> {
  return readIndexedReport(reportId, { summaryOnly: true });
}

export async function checkGitDiagnostic(): Promise<DiagnosticCheck> {
  return checkGit();
}

async function checkGit(): Promise<DiagnosticCheck> {
  try {
    const version = await runGit(["--version"], process.cwd());
    return { id: "git", label: "Git", status: "ok", message: version.trim() };
  } catch (error) {
    return { id: "git", label: "Git", status: "error", message: getErrorMessage(error) };
  }
}

async function checkJsonFile<T>(
  id: "config" | "projects",
  label: string,
  file: string,
  loader: () => Promise<T>,
): Promise<DiagnosticCheck> {
  try {
    await access(file);
    await loader();
    return { id, label, status: "ok", message: file };
  } catch (error) {
    const missing =
      error instanceof ConfigNotFoundError ||
      error instanceof ProjectsIndexNotFoundError ||
      (isNodeError(error) && error.code === "ENOENT");
    return {
      id,
      label,
      status: missing ? "warning" : "error",
      message: missing ? `尚未创建：${file}` : getErrorMessage(error),
    };
  }
}

async function checkOutputRoot(config: Config | null): Promise<DiagnosticCheck> {
  if (!config) {
    return {
      id: "output",
      label: "报告目录",
      status: "warning",
      message: "完成全局配置后检查报告目录。",
    };
  }

  const outputRoot = getOutputRoot(config.outputRoot);
  try {
    await access(outputRoot);
    return { id: "output", label: "报告目录", status: "ok", message: outputRoot };
  } catch {
    return {
      id: "output",
      label: "报告目录",
      status: "warning",
      message: `目录尚未创建：${outputRoot}`,
    };
  }
}

async function checkSummaryMetadata(outputRoot: string): Promise<DiagnosticCheck[]> {
  const checks: DiagnosticCheck[] = [];
  const summaryRoot = path.join(outputRoot, SUMMARY_DIR_NAME);
  for (const year of await readDirectories(summaryRoot)) {
    for (const month of await readDirectories(path.join(summaryRoot, year.name))) {
      const monthDir = path.join(summaryRoot, year.name, month.name);
      for (const entry of await readFiles(monthDir)) {
        const file = path.join(monthDir, entry.name);
        const relative = path.relative(outputRoot, file).replaceAll("\\", "/");
        if (entry.name.endsWith(SUMMARY_METADATA_SUFFIX)) {
          const markdownFile = file.slice(0, -SUMMARY_METADATA_SUFFIX.length) + ".md";
          if (!(await fileExists(markdownFile))) {
            checks.push({
              id: `summary-metadata:${relative}`,
              label: `报告关联信息 (${relative})`,
              status: "error",
              message: "Orphan summary sidecar without Markdown.",
            });
          }
          continue;
        }
        if (path.extname(entry.name).toLowerCase() !== ".md") continue;
        const identity = parseSummaryIdentity(path.basename(entry.name, ".md"));
        if (!identity) continue;
        const metadata = await inspectSummaryMetadata(file, identity.period, undefined, identity);
        checks.push({
          id: `summary-metadata:${relative}`,
          label: `报告关联信息 (${relative})`,
          status: metadata.status !== "invalid" ? "ok" : "error",
          message:
            metadata.status === "valid"
              ? `${metadata.reportType} sidecar and content hash are valid.`
              : (metadata.message ?? "Invalid summary sidecar."),
        });
      }
    }
  }
  return checks;
}

async function readDirectories(directory: string) {
  return (await readEntries(directory)).filter((entry) => entry.isDirectory());
}

async function readFiles(directory: string) {
  return (await readEntries(directory)).filter((entry) => entry.isFile());
}

async function readEntries(directory: string) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return [];
    throw error;
  }
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return false;
    throw error;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
