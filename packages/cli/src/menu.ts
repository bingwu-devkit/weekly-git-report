import {
  getAiConfigurationStatus,
  getFeishuConfigurationStatus,
  listIndexedReports,
  loadTasksSnapshot,
  readIndexedReport,
  readSummaryTemplate,
  restoreTrashedReport,
  trashSummaryReport,
} from "@weekly-git-report/core";
import type { ReportType } from "@weekly-git-report/shared";
import {
  approveReportRun,
  cancelReportRun,
  generateManualReport,
  listReportRuns,
  maintainReportRuns,
  publishSavedReport,
  readRunDraft,
  regenerateReportRun,
  resolveCurrentPeriod,
  testAndSaveAiConfiguration,
  testAndSaveFeishuConfiguration,
} from "@weekly-git-report/workflow";

import { runAiConfigureCommand } from "./commands/ai.js";
import { runFeishuConfigureCommand } from "./commands/feishu.js";
import { runEditConfigCommand, runInitCommand, runShowConfigCommand } from "./commands/init.js";
import { runDoctorCommand, runOverviewCommand } from "./commands/overview.js";
import {
  runAddProjectCommand,
  runEditProjectCommand,
  runImportProjectsCommand,
  runListProjectsCommand,
  runRemoveProjectCommand,
  runSyncProjectsCommand,
} from "./commands/projects.js";
import {
  formatReportDocumentHuman,
  formatRunHuman,
  formatRunsHuman,
  formatSecretStatusHuman,
  formatTasksHuman,
  formatTemplateHuman,
} from "./utils/formatters.js";
import { getOutputFormat, setOutputFormat } from "./utils/output.js";
import { parsePeriodOptions, parseReportType } from "./utils/parsers.js";
import { promptOptions, prompts } from "./utils/prompt.js";

export async function runInteractiveMenu(): Promise<void> {
  const previousFormat = getOutputFormat();
  setOutputFormat("human");
  try {
    const answer = await prompts(
      {
        type: "select",
        name: "action",
        message: "weekly-git-report",
        choices: [
          { title: "Overview & Diagnostics", value: "overview" },
          { title: "Generate AI Report (Interactive Draft Review)", value: "generate" },
          { title: "Browse / Publish / Trash Reports", value: "reports" },
          { title: "View Runs & Pending Drafts", value: "runs" },
          { title: "Manage Repositories", value: "projects" },
          { title: "View Summary Templates", value: "templates" },
          { title: "Configure / Test Built-in AI", value: "ai" },
          { title: "Configure / Test Feishu Bot", value: "feishu" },
          { title: "View Scheduled Tasks", value: "tasks" },
          { title: "Initialize / Edit Global Config", value: "config" },
          { title: "Run Deep Doctor Check", value: "doctor" },
        ],
      },
      promptOptions(),
    );

    switch (answer.action) {
      case "overview":
        return runOverviewCommand();
      case "doctor":
        return runDoctorCommand();
      case "generate":
        return interactiveGenerateFlow();
      case "reports":
        return interactiveReportsMenu();
      case "runs":
        return interactiveRunsMenu();
      case "projects":
        return interactiveProjectsMenu();
      case "templates":
        return interactiveTemplatesMenu();
      case "ai":
        return interactiveAiMenu();
      case "feishu":
        return interactiveFeishuMenu();
      case "tasks": {
        const snapshot = await loadTasksSnapshot();
        console.log(formatTasksHuman(snapshot));
        return;
      }
      case "config":
        return interactiveConfigMenu();
    }
  } finally {
    setOutputFormat(previousFormat);
  }
}

async function interactiveConfigMenu(): Promise<void> {
  const answer = await prompts(
    {
      type: "select",
      name: "action",
      message: "Configuration",
      choices: [
        { title: "Show current configuration", value: "show" },
        { title: "Initialize configuration", value: "init" },
        { title: "Edit global configuration", value: "edit" },
      ],
    },
    promptOptions(),
  );
  if (answer.action === "show") return runShowConfigCommand();
  if (answer.action === "init") return runInitCommand();
  if (answer.action === "edit") return runEditConfigCommand();
}

async function interactiveProjectsMenu(): Promise<void> {
  const answer = await prompts(
    {
      type: "select",
      name: "action",
      message: "Repositories",
      choices: [
        { title: "List repositories", value: "list" },
        { title: "Sync repositories", value: "sync" },
        { title: "Add repository", value: "add" },
        { title: "Import repositories from folder", value: "import" },
        { title: "Edit repository", value: "edit" },
        { title: "Remove repository", value: "remove" },
      ],
    },
    promptOptions(),
  );
  if (answer.action === "list") return runListProjectsCommand();
  if (answer.action === "sync") return runSyncProjectsCommand();
  if (answer.action === "add") return runAddProjectCommand();
  if (answer.action === "import") return runImportProjectsCommand();
  if (answer.action === "edit") return runEditProjectCommand();
  if (answer.action === "remove") return runRemoveProjectCommand();
}

async function interactiveTemplatesMenu(): Promise<void> {
  const answer = await prompts(
    {
      type: "select",
      name: "type",
      message: "Select summary template to view",
      choices: [
        { title: "Weekly", value: "weekly" },
        { title: "Daily", value: "daily" },
        { title: "Monthly", value: "monthly" },
        { title: "Custom", value: "custom" },
      ],
    },
    promptOptions(),
  );
  const result = await readSummaryTemplate({ reportType: parseReportType(String(answer.type)) });
  console.log(formatTemplateHuman(result));
}

async function interactiveAiMenu(): Promise<void> {
  const answer = await prompts(
    {
      type: "select",
      name: "action",
      message: "Built-in AI",
      choices: [
        { title: "Status", value: "status" },
        { title: "Configure / Update", value: "configure" },
        { title: "Test connection", value: "test" },
      ],
    },
    promptOptions(),
  );
  if (answer.action === "status") {
    console.log(formatSecretStatusHuman("AI", await getAiConfigurationStatus()));
  } else if (answer.action === "configure") {
    await runAiConfigureCommand();
  } else if (answer.action === "test") {
    const result = await testAndSaveAiConfiguration();
    console.log(formatSecretStatusHuman("AI", result.status));
  }
}

async function interactiveFeishuMenu(): Promise<void> {
  const answer = await prompts(
    {
      type: "select",
      name: "action",
      message: "Feishu Bot",
      choices: [
        { title: "Status", value: "status" },
        { title: "Configure / Update", value: "configure" },
        { title: "Send test message", value: "test" },
      ],
    },
    promptOptions(),
  );
  if (answer.action === "status") {
    console.log(formatSecretStatusHuman("Feishu", await getFeishuConfigurationStatus()));
  } else if (answer.action === "configure") {
    await runFeishuConfigureCommand();
  } else if (answer.action === "test") {
    const result = await testAndSaveFeishuConfiguration();
    console.log(formatSecretStatusHuman("Feishu", result.status));
  }
}

async function interactiveReportsMenu(): Promise<void> {
  const scope = await prompts(
    {
      type: "select",
      name: "mode",
      message: "Reports",
      choices: [
        { title: "Browse active Summary reports", value: "active" },
        { title: "Browse Trashed reports", value: "trashed" },
      ],
    },
    promptOptions(),
  );
  const trashed = scope.mode === "trashed";
  const reports = await listIndexedReports({
    trashed,
    filter: { kind: "summary", limit: 30 },
  });
  if (reports.length === 0) {
    console.log(trashed ? "Trash is empty." : "No summary reports found.");
    return;
  }
  const picked = await prompts(
    {
      type: "select",
      name: "id",
      message: "Select report",
      choices: reports.map((report) => ({
        title: `${report.title} (${report.period ? `${report.period.start}..${report.period.end}` : report.modifiedAt.slice(0, 10)})`,
        description: report.id,
        value: report.id,
      })),
    },
    promptOptions(),
  );
  const id = String(picked.id);
  const doc = await readIndexedReport(id);
  console.log(formatReportDocumentHuman(doc));

  const actionChoices = trashed
    ? [
        { title: "Restore report", value: "restore" },
        { title: "Done", value: "done" },
      ]
    : [
        { title: "Publish to Feishu", value: "publish" },
        { title: "Move to Trash", value: "trash" },
        { title: "Done", value: "done" },
      ];
  const next = await prompts(
    { type: "select", name: "action", message: "Action", choices: actionChoices },
    promptOptions(),
  );
  if (next.action === "publish") {
    await publishSavedReport(id);
    console.log(`Published ${id} to Feishu.`);
  } else if (next.action === "trash") {
    await trashSummaryReport(id);
    console.log(`Moved ${id} to trash.`);
  } else if (next.action === "restore") {
    const restored = await restoreTrashedReport(id);
    console.log(`Restored ${restored.restoredId}.`);
  }
}

async function interactiveRunsMenu(): Promise<void> {
  await maintainReportRuns();
  const runs = listReportRuns(20);
  console.log(formatRunsHuman({ runs }));
}

async function interactiveGenerateFlow(): Promise<void> {
  const typeAnswer = await prompts(
    {
      type: "select",
      name: "type",
      message: "Report type",
      choices: [
        { title: "Weekly (current week)", value: "weekly" },
        { title: "Daily (today)", value: "daily" },
        { title: "Monthly (current month)", value: "monthly" },
        { title: "Custom period", value: "custom" },
      ],
    },
    promptOptions(),
  );
  const reportType: ReportType = parseReportType(String(typeAnswer.type));
  let period = reportType === "custom" ? undefined : resolveCurrentPeriod(reportType);
  let title: string | undefined;
  let templateType: ReportType | undefined;

  if (reportType === "custom") {
    const customAnswer = await prompts(
      [
        { type: "text", name: "start", message: "Start date (YYYY-MM-DD)" },
        { type: "text", name: "end", message: "End date (YYYY-MM-DD)" },
        { type: "text", name: "title", message: "Report title (optional)" },
        {
          type: "select",
          name: "templateType",
          message: "Template type",
          choices: [
            { title: "Custom", value: "custom" },
            { title: "Weekly", value: "weekly" },
            { title: "Daily", value: "daily" },
            { title: "Monthly", value: "monthly" },
          ],
        },
      ],
      promptOptions(),
    );
    period = parsePeriodOptions(String(customAnswer.start).trim(), String(customAnswer.end).trim());
    title = String(customAnswer.title ?? "").trim() || undefined;
    templateType = parseReportType(String(customAnswer.templateType));
  }

  const contextAnswer = await prompts(
    { type: "text", name: "context", message: "Additional context (optional)" },
    promptOptions(),
  );
  const userContext = String(contextAnswer.context ?? "").trim() || undefined;

  let run = await generateManualReport({
    reportType,
    ...(templateType ? { templateType } : {}),
    period: period!,
    ...(title ? { title } : {}),
    ...(userContext ? { userContext } : {}),
    onTextDelta: (_runId, delta) => {
      if (delta) process.stderr.write(delta);
    },
  });
  process.stderr.write("\n\n");

  while (run.status === "awaiting_review") {
    const draft = await readRunDraft(run.id);
    console.log("--- Draft Preview ---");
    console.log(draft.trimEnd());
    console.log("---------------------");
    const review = await prompts(
      {
        type: "select",
        name: "decision",
        message: "Review draft",
        choices: [
          { title: "Approve & Save", value: "save" },
          { title: "Approve, Save & Publish to Feishu", value: "publish" },
          { title: "Regenerate draft", value: "regenerate" },
          { title: "Cancel run", value: "cancel" },
          { title: "Keep as awaiting_review (decide later)", value: "later" },
        ],
      },
      promptOptions(),
    );
    if (review.decision === "save") {
      run = await approveReportRun(run.id, undefined, { publish: false });
      break;
    }
    if (review.decision === "publish") {
      run = await approveReportRun(run.id, undefined, { publish: true });
      break;
    }
    if (review.decision === "regenerate") {
      run = await regenerateReportRun(run.id, {
        onTextDelta: (delta) => {
          if (delta) process.stderr.write(delta);
        },
      });
      process.stderr.write("\n\n");
      continue;
    }
    if (review.decision === "cancel") {
      run = cancelReportRun(run.id);
      break;
    }
    break;
  }

  console.log(formatRunHuman(run));
}
