import type { IndexedReportFile, ReportFilterOptions } from "./types.js";

export function filterIndexedReports(
  reports: IndexedReportFile[],
  filter: ReportFilterOptions = {},
): IndexedReportFile[] {
  const kind = filter.kind ?? "all";
  const rawRole = filter.rawRole ?? "all";
  const query = filter.query?.trim().toLocaleLowerCase();

  let start = filter.start;
  let end = filter.end;
  if (start && end && start > end) {
    [start, end] = [end, start];
  }

  const filtered = reports.filter((report) => {
    if (kind !== "all" && report.kind !== kind) return false;
    if (report.kind === "raw" && !matchesRawRole(report, rawRole)) return false;
    if (
      filter.reportType &&
      (report.kind !== "summary" || report.reportType !== filter.reportType)
    ) {
      return false;
    }
    if ((start || end) && !matchesDateRange(report, start, end)) return false;
    if (query && !getReportSearchText(report).includes(query)) return false;
    return true;
  });

  return filter.limit !== undefined ? filtered.slice(0, filter.limit) : filtered;
}

function matchesRawRole(
  report: IndexedReportFile,
  role: NonNullable<ReportFilterOptions["rawRole"]>,
): boolean {
  if (role === "all") return true;
  if (role === "index") return report.role === "raw-index";
  return report.role === "raw-project";
}

function matchesDateRange(report: IndexedReportFile, start?: string, end?: string): boolean {
  if (report.period) {
    if (end && report.period.start > end) return false;
    if (start && report.period.end < start) return false;
    return true;
  }
  const modifiedDate = report.modifiedAt.slice(0, 10);
  if (start && modifiedDate < start) return false;
  if (end && modifiedDate > end) return false;
  return true;
}

function getReportSearchText(report: IndexedReportFile): string {
  return [report.title, report.projectName, report.name, report.relativePath]
    .filter(Boolean)
    .join("\n")
    .toLocaleLowerCase();
}
