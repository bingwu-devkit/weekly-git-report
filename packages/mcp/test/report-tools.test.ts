import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Core from "@weekly-git-report/core";
import type * as Workflow from "@weekly-git-report/workflow";

const core = vi.hoisted(() => ({
  readSummaryTemplate: vi.fn<typeof Core.readSummaryTemplate>(),
}));

const workflow = vi.hoisted(() => ({
  cancelReportRun: vi.fn<typeof Workflow.cancelReportRun>(),
  completeExternalRun: vi.fn<typeof Workflow.completeExternalRun>(),
  failExternalRun: vi.fn<typeof Workflow.failExternalRun>(),
  getReportRun: vi.fn<typeof Workflow.getReportRun>(),
  getSanitizedWorkspaceOverview: vi.fn<typeof Workflow.getSanitizedWorkspaceOverview>(),
  listReportRuns: vi.fn<typeof Workflow.listReportRuns>(),
  listSanitizedProjects: vi.fn<typeof Workflow.listSanitizedProjects>(),
  listSanitizedReports: vi.fn<typeof Workflow.listSanitizedReports>(),
  maintainReportRuns: vi.fn<typeof Workflow.maintainReportRuns>(),
  prepareReportRun: vi.fn<typeof Workflow.prepareReportRun>(),
  publishReportRun: vi.fn<typeof Workflow.publishReportRun>(),
  publishSavedReport: vi.fn<typeof Workflow.publishSavedReport>(),
  readSanitizedReport: vi.fn<typeof Workflow.readSanitizedReport>(),
  resolveCurrentPeriod: vi.fn<typeof Workflow.resolveCurrentPeriod>(),
}));

vi.mock("@weekly-git-report/core", () => core);
vi.mock("@weekly-git-report/workflow", () => workflow);

import { createMcpServer, readMcpPackageVersion } from "../src/server.js";
import { completeReport } from "../src/tools/complete-report.js";
import { failReport } from "../src/tools/fail-report.js";
import { prepareReport } from "../src/tools/prepare-report.js";
import { publishReport } from "../src/tools/publish-report.js";
import {
  getOverview,
  listProjectsTool,
  listReportsTool,
  readReportTool,
  readTemplateTool,
} from "../src/tools/query-tools.js";
import { cancelReport, getRun, listRuns, publishSavedReportTool } from "../src/tools/run-tools.js";

beforeEach(() => {
  vi.clearAllMocks();
  workflow.maintainReportRuns.mockResolvedValue(undefined);
});

describe("MCP report tools", () => {
  it("prepares a normalized external-agent run with the current standard period", async () => {
    const period = { start: "2026-08-24", end: "2026-08-30" };
    const prepared = {
      run: { id: "run-1", status: "generating" },
      template: "# 周报",
      generationInput: { version: 2, runId: "run-1" },
      generationInputFile: "ignored.json",
    } as Awaited<ReturnType<typeof Workflow.prepareReportRun>>;
    workflow.resolveCurrentPeriod.mockReturnValue(period);
    workflow.prepareReportRun.mockResolvedValue(prepared);

    await expect(prepareReport({ reportType: "weekly" })).resolves.toEqual({
      runId: "run-1",
      run: prepared.run,
      template: prepared.template,
      generationInput: prepared.generationInput,
    });
    expect(workflow.resolveCurrentPeriod).toHaveBeenCalledWith("weekly");
    expect(workflow.prepareReportRun).toHaveBeenCalledWith({
      reportType: "weekly",
      period,
      generator: "external-agent",
      trigger: "external-agent",
      projectIds: [],
    });
  });

  it("supports templateType on custom reports and rejects mismatched templateType on standard reports", async () => {
    const period = { start: "2026-08-01", end: "2026-08-15" };
    const prepared = {
      run: { id: "run-custom", status: "generating" },
      template: "# 周报",
      generationInput: { version: 2, runId: "run-custom" },
      generationInputFile: "ignored.json",
    } as Awaited<ReturnType<typeof Workflow.prepareReportRun>>;
    workflow.prepareReportRun.mockResolvedValue(prepared);

    await prepareReport({
      reportType: "custom",
      templateType: "weekly",
      period,
      title: "迭代总结",
    });

    expect(workflow.prepareReportRun).toHaveBeenCalledWith({
      reportType: "custom",
      templateType: "weekly",
      period,
      title: "迭代总结",
      generator: "external-agent",
      trigger: "external-agent",
      projectIds: [],
    });

    await expect(prepareReport({ reportType: "weekly", templateType: "daily" })).rejects.toThrow(
      "Only custom reports can use a different template type.",
    );
  });

  it("requires an explicit period for custom reports", async () => {
    await expect(prepareReport({ reportType: "custom" })).rejects.toThrow(
      "Custom reports require an explicit period.",
    );
    expect(workflow.prepareReportRun).not.toHaveBeenCalled();
  });

  it("passes the external Markdown through without trimming it", async () => {
    const succeeded = { id: "run-1", status: "succeeded" } as Awaited<
      ReturnType<typeof Workflow.completeExternalRun>
    >;
    workflow.completeExternalRun.mockResolvedValue(succeeded);

    await expect(
      completeReport({
        runId: "run-1",
        content: "  # 报告\\n",
        publish: false,
      }),
    ).resolves.toBe(succeeded);
    expect(workflow.completeExternalRun).toHaveBeenCalledWith("run-1", "  # 报告\\n", {
      publish: false,
      force: false,
    });
  });

  it("returns the saved run when only Feishu publishing failed", async () => {
    const failed = {
      id: "run-1",
      status: "publish_failed",
      summaryPath: "summary/report.md",
      error: { message: "Feishu unavailable" },
    } as ReturnType<typeof Workflow.getReportRun>;
    workflow.completeExternalRun.mockRejectedValue(new Error("Feishu unavailable"));
    workflow.getReportRun.mockReturnValue(failed);

    await expect(
      completeReport({
        runId: "run-1",
        content: "# 报告",
        publish: true,
      }),
    ).resolves.toBe(failed);
  });

  it("fails and cancels unfinished external-agent runs", () => {
    const failed = { id: "run-1", status: "failed" } as ReturnType<typeof Workflow.failExternalRun>;
    const cancelled = { id: "run-2", status: "cancelled" } as ReturnType<
      typeof Workflow.cancelReportRun
    >;
    workflow.failExternalRun.mockReturnValue(failed);
    workflow.cancelReportRun.mockReturnValue(cancelled);

    expect(failReport({ runId: "run-1", message: "Agent failed" })).toBe(failed);
    expect(cancelReport({ runId: "run-2" })).toBe(cancelled);
    expect(workflow.cancelReportRun).toHaveBeenCalledWith("run-2");
  });

  it("publishes a saved run or saved report by id", async () => {
    const failed = { id: "run-1", status: "publish_failed" } as ReturnType<
      typeof Workflow.getReportRun
    >;
    workflow.publishReportRun.mockRejectedValue(new Error("Feishu unavailable"));
    workflow.getReportRun.mockReturnValue(failed);

    await expect(publishReport({ runId: "run-1" })).resolves.toBe(failed);

    workflow.publishSavedReport.mockResolvedValue({
      reportId: "summary/2026/08/2026-08-17_2026-08-23.weekly.md",
      summaryPath: "/abs/path/ignored.md",
      published: true,
    });
    await expect(
      publishSavedReportTool({
        reportId: "summary/2026/08/2026-08-17_2026-08-23.weekly.md",
      }),
    ).resolves.toEqual({
      reportId: "summary/2026/08/2026-08-17_2026-08-23.weekly.md",
      published: true,
    });
  });

  it("queries runs, overview, sanitized projects, summary reports, and sanitized templates", async () => {
    const run = { id: "run-1", status: "succeeded" } as ReturnType<typeof Workflow.getReportRun>;
    workflow.getReportRun.mockReturnValue(run);
    workflow.listReportRuns.mockReturnValue([run]);
    workflow.getSanitizedWorkspaceOverview.mockResolvedValue({
      initialized: true,
      identityCount: 1,
      projectCount: 2,
      enabledProjectCount: 2,
      reportCount: 3,
      enabledTaskCount: 1,
      aiConfigured: true,
      aiTested: true,
      feishuConfigured: false,
      feishuTested: false,
      runCounts: { succeeded: 3 },
      diagnostics: [{ id: "git", label: "Git", status: "ok" }],
    });
    workflow.listSanitizedProjects.mockResolvedValue({
      projects: [{ id: "repo-a", name: "Repo A", branch: "main", enabled: true }],
    });
    workflow.listSanitizedReports.mockResolvedValue({ reports: [] });
    workflow.readSanitizedReport.mockResolvedValue({
      id: "summary/2026/08/2026-08-17_2026-08-23.weekly.md",
      kind: "summary",
      content: "# 周报\n",
    } as Awaited<ReturnType<typeof Workflow.readSanitizedReport>>);
    core.readSummaryTemplate.mockResolvedValue({
      formatVersion: 1,
      type: "weekly",
      created: false,
      template: {
        content: "# {{startDate}} ~ {{endDate}}\n",
        renderedContent: null,
        path: "C:/secret/local/path/summary.md",
        revision: "rev-1",
        defaultRevision: "rev-1",
        isDefault: true,
      },
    });

    await expect(getRun({ runId: "run-1" })).resolves.toBe(run);
    expect(workflow.maintainReportRuns).toHaveBeenCalledTimes(1);

    await expect(listRuns({ limit: 5, status: "succeeded" })).resolves.toEqual({ runs: [run] });
    expect(workflow.listReportRuns).toHaveBeenCalledWith({ limit: 5, status: "succeeded" });

    await expect(getOverview({})).resolves.toMatchObject({ initialized: true, projectCount: 2 });
    await expect(listProjectsTool({})).resolves.toEqual({
      projects: [{ id: "repo-a", name: "Repo A", branch: "main", enabled: true }],
    });
    await expect(listReportsTool({ reportType: "weekly", limit: 10 })).resolves.toEqual({
      reports: [],
    });
    await expect(
      readReportTool({ reportId: "summary/2026/08/2026-08-17_2026-08-23.weekly.md" }),
    ).resolves.toMatchObject({ kind: "summary" });

    const templateResult = await readTemplateTool({ reportType: "weekly" });
    expect(templateResult.template).not.toHaveProperty("path");
    expect(templateResult.template.revision).toBe("rev-1");
  });

  it("reads the real MCP package version and creates the server cleanly", () => {
    expect(readMcpPackageVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(readMcpPackageVersion()).not.toBe("0.0.0");
    expect(createMcpServer()).toBeDefined();
  });
});
