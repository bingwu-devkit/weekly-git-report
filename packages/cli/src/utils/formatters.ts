import { bold, cyan, dim, green, red, yellow } from "kolorist";

import type {
  Config,
  DiagnosticCheck,
  IndexedReportFile,
  ReportDocument,
  ReportRun,
  ReportTask,
  SecretConfigurationStatus,
  SummaryTemplateResult,
  WorkspaceOverview,
} from "@weekly-git-report/shared";

export function formatDiagnosticsHuman(checks: DiagnosticCheck[]): string {
  return checks
    .map((check) => {
      const icon =
        check.status === "ok" ? green("✓") : check.status === "warning" ? yellow("!") : red("✖");
      return `${icon} ${bold(check.label)} ${dim(`(${check.id})`)}: ${check.message}`;
    })
    .join("\n");
}

export function formatOverviewHuman(overview: WorkspaceOverview): string {
  const lines: string[] = [
    bold(cyan("Weekly Git Report Overview")),
    `Initialized: ${overview.initialized ? green("yes") : yellow("no")}`,
    `Repositories: ${overview.enabledProjectCount}/${overview.projectCount} enabled`,
    `Reports: ${overview.reportCount}`,
    `Scheduled tasks: ${overview.enabledTaskCount} enabled`,
  ];
  const runEntries = Object.entries(overview.runCounts).filter(([, count]) => Boolean(count));
  if (runEntries.length > 0) {
    lines.push(`Runs: ${runEntries.map(([status, count]) => `${status}=${count}`).join(", ")}`);
  }
  if (overview.config) {
    lines.push(`Output root: ${overview.config.outputRoot}`);
    lines.push(`Cache root: ${overview.config.repositoryCacheRoot}`);
  }
  if (overview.diagnostics.length > 0) {
    lines.push("", bold("Diagnostics"), formatDiagnosticsHuman(overview.diagnostics));
  }
  return lines.join("\n");
}

export function formatConfigHuman(data: { config: Config; revision: string | null }): string {
  const { config, revision } = data;
  const identities = config.identities.map((item) => `${item.name} <${item.email}>`).join(", ");
  return [
    bold(cyan("Global Configuration")),
    `Output root: ${config.outputRoot}`,
    `Cache root: ${config.repositoryCacheRoot}`,
    `Include empty projects: ${config.includeEmptyProjects ? "yes" : "no"}`,
    `Identities: ${identities}`,
    ...(revision ? [`Revision: ${dim(revision)}`] : []),
  ].join("\n");
}

export function formatProjectsHuman(data: {
  projects: Array<{
    id: string;
    name: string;
    branch: string;
    enabled: boolean;
    path?: string;
    localPath?: string;
    runtime?: { status: string; latestCommit?: { hash: string; subject: string } | null };
  }>;
}): string {
  if (data.projects.length === 0) return dim("No repositories configured.");
  return data.projects
    .map((project) => {
      const state = project.enabled ? green("enabled") : dim("disabled");
      const runtime = project.runtime?.status ?? "unknown";
      const commit = project.runtime?.latestCommit
        ? ` — ${dim(project.runtime.latestCommit.hash.slice(0, 7))} ${project.runtime.latestCommit.subject}`
        : "";
      return `${bold(project.name)} ${dim(`(${project.id})`)} [${project.branch}] ${state} · ${runtime}${commit}`;
    })
    .join("\n");
}

export function formatReportsHuman(data: { reports: IndexedReportFile[] }): string {
  if (data.reports.length === 0) return dim("No reports found.");
  return data.reports
    .map((report) => {
      const period = report.period ? `${report.period.start}..${report.period.end}` : "no-period";
      const type = report.reportType ?? report.role;
      const meta =
        report.summaryMetadataStatus && report.summaryMetadataStatus !== "valid"
          ? ` ${yellow(`[${report.summaryMetadataStatus}]`)}`
          : "";
      const trashed = report.trashed ? ` ${red("[trashed]")}` : "";
      return `${bold(report.title)} ${dim(`(${type}, ${period})`)}${meta}${trashed}\n  ${dim(report.id)}`;
    })
    .join("\n");
}

export function formatReportDocumentHuman(report: ReportDocument): string {
  const period = report.period ? `${report.period.start} ~ ${report.period.end}` : "";
  return [
    `${bold(cyan(report.title))} ${dim(period)}`,
    dim(report.id),
    "",
    report.content.trimEnd(),
  ].join("\n");
}

export function formatRunHuman(run: ReportRun): string {
  const statusColor =
    run.status === "succeeded"
      ? green(run.status)
      : run.status === "failed" || run.status === "publish_failed"
        ? red(run.status)
        : yellow(run.status);
  const lines = [
    `${bold(run.id)} [${statusColor}] ${run.reportType} (${run.period.start} ~ ${run.period.end})`,
    `Generator: ${run.generator} · Trigger: ${run.trigger} · Attempt: ${run.attempt}`,
  ];
  if (run.provider || run.model) {
    lines.push(`Model: ${[run.provider, run.model].filter(Boolean).join(" / ")}`);
  }
  if (run.summaryPath) lines.push(`Summary: ${run.summaryPath}`);
  if (run.draftPath) lines.push(`Draft: ${run.draftPath}`);
  if (run.error) lines.push(`${red("Error")}: [${run.error.code}] ${run.error.message}`);
  return lines.join("\n");
}

export function formatRunsHuman(data: { runs: ReportRun[] }): string {
  if (data.runs.length === 0) return dim("No runs found.");
  return data.runs.map(formatRunHuman).join("\n\n");
}

export function formatTasksHuman(data: {
  document: { tasks: ReportTask[] };
  revision?: string | null;
}): string {
  if (data.document.tasks.length === 0) return dim("No tasks configured.");
  return data.document.tasks
    .map((task) => {
      const state = task.enabled ? green("enabled") : dim("disabled");
      const time = `${String(task.schedule.hour).padStart(2, "0")}:${String(task.schedule.minute).padStart(2, "0")}`;
      const publish = task.publishToFeishu ? " + feishu" : "";
      return `${bold(task.name)} ${dim(`(${task.id})`)} [${task.cadence} @ ${time}] ${state} · ${task.mode}${publish}`;
    })
    .join("\n");
}

export function formatSecretStatusHuman(label: string, status: SecretConfigurationStatus): string {
  if (!status.configured) return `${bold(label)}: ${yellow("not configured")}`;
  const lines = [`${bold(label)}: ${green("configured")}`];
  if (status.provider) lines.push(`Provider: ${status.provider}`);
  if (status.baseUrl) lines.push(`Base URL: ${status.baseUrl}`);
  if (status.model) lines.push(`Model: ${status.model}`);
  if (status.apiKeyMasked) lines.push(`API Key: ${status.apiKeyMasked}`);
  if (status.webhookUrlMasked) lines.push(`Webhook: ${status.webhookUrlMasked}`);
  if (status.signingEnabled !== undefined) {
    lines.push(
      `Signing secret: ${status.signingEnabled ? (status.signingSecretMasked ?? "enabled") : "disabled"}`,
    );
  }
  if (status.testedAt) lines.push(`Tested at: ${status.testedAt}`);
  return lines.join("\n");
}

export function formatTemplateHuman(result: SummaryTemplateResult): string {
  return [
    `${bold(cyan(`Template (${result.type})`))} ${result.template.isDefault ? dim("[default]") : yellow("[custom]")}`,
    `Path: ${result.template.path}`,
    `Revision: ${dim(result.template.revision)}`,
    "",
    (result.template.renderedContent ?? result.template.content).trimEnd(),
  ].join("\n");
}
