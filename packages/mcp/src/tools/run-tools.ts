import {
  CancelReportInputSchema,
  GetRunInputSchema,
  ListRunsInputSchema,
  PublishSavedReportInputSchema,
} from "@weekly-git-report/shared";
import {
  cancelReportRun,
  getReportRun,
  listReportRuns,
  maintainReportRuns,
  publishSavedReport,
} from "@weekly-git-report/workflow";

export function cancelReport(input: unknown) {
  const args = CancelReportInputSchema.parse(input);
  return cancelReportRun(args.runId);
}

export async function getRun(input: unknown) {
  const args = GetRunInputSchema.parse(input);
  await maintainReportRuns();
  return getReportRun(args.runId);
}

export async function listRuns(input: unknown) {
  const args = ListRunsInputSchema.parse(input ?? {});
  await maintainReportRuns();
  return {
    runs: listReportRuns({
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
      ...(args.status ? { status: args.status } : {}),
      ...(args.reportType ? { reportType: args.reportType } : {}),
    }),
  };
}

export async function publishSavedReportTool(input: unknown) {
  const args = PublishSavedReportInputSchema.parse(input);
  const result = await publishSavedReport(args.reportId);
  return {
    reportId: result.reportId,
    published: result.published,
  };
}
