import { readSummaryTemplate } from "@weekly-git-report/core";
import {
  GetOverviewInputSchema,
  ListProjectsInputSchema,
  ListReportsInputSchema,
  ReadReportInputSchema,
  ReadTemplateInputSchema,
} from "@weekly-git-report/shared";
import {
  getSanitizedWorkspaceOverview,
  listSanitizedProjects,
  listSanitizedReports,
  readSanitizedReport,
} from "@weekly-git-report/workflow";

export async function getOverview(input: unknown) {
  GetOverviewInputSchema.parse(input ?? {});
  return getSanitizedWorkspaceOverview();
}

export async function listProjectsTool(input: unknown) {
  ListProjectsInputSchema.parse(input ?? {});
  return listSanitizedProjects();
}

export async function listReportsTool(input: unknown) {
  const args = ListReportsInputSchema.parse(input ?? {});
  return listSanitizedReports(args);
}

export async function readReportTool(input: unknown) {
  const args = ReadReportInputSchema.parse(input);
  return readSanitizedReport(args.reportId);
}

export async function readTemplateTool(input: unknown) {
  const args = ReadTemplateInputSchema.parse(input ?? {});
  const result = await readSummaryTemplate({
    reportType: args.reportType,
    ...(args.period ? { period: args.period } : {}),
    ...(args.title ? { reportTitle: args.title } : {}),
  });
  return {
    formatVersion: result.formatVersion,
    type: result.type,
    created: result.created,
    template: {
      content: result.template.content,
      renderedContent: result.template.renderedContent,
      revision: result.template.revision,
      defaultRevision: result.template.defaultRevision,
      isDefault: result.template.isDefault,
    },
  };
}
