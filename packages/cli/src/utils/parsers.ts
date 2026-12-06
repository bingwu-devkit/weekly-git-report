import {
  AiProviderSchema,
  IdentitySchema,
  PeriodSchema,
  ReportCadenceSchema,
  ReportRunStatusSchema,
  ReportTaskModeSchema,
  ReportTypeSchema,
} from "@weekly-git-report/shared";
import type {
  AiProvider,
  Identity,
  Period,
  RawRoleFilter,
  ReportCadence,
  ReportKindFilter,
  ReportRunStatus,
  ReportTaskMode,
  ReportType,
} from "@weekly-git-report/shared";

import type { OutputFormat } from "./output.js";

export function collectOption(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

export function parseOutputFormat(value: string): OutputFormat {
  if (value === "json" || value === "human") return value;
  throw new Error(`Unsupported output format: ${value}. Expected "json" or "human".`);
}

export function parseReportType(value: string): ReportType {
  return ReportTypeSchema.parse(value);
}

export function parseReportCadence(value: string): ReportCadence {
  return ReportCadenceSchema.parse(value);
}

export function parseTaskMode(value: string): ReportTaskMode {
  return ReportTaskModeSchema.parse(value);
}

export function parseAiProvider(value: string): AiProvider {
  return AiProviderSchema.parse(value);
}

export function parseRunStatus(value: string): ReportRunStatus {
  return ReportRunStatusSchema.parse(value);
}

export function parseReportKindFilter(value: string): ReportKindFilter {
  if (value === "all" || value === "summary" || value === "raw") return value;
  throw new Error(`Unsupported report kind: ${value}. Expected "summary", "raw", or "all".`);
}

export function parseRawRoleFilter(value: string): RawRoleFilter {
  if (value === "all" || value === "index" || value === "project") {
    return value;
  }
  throw new Error(`Unsupported raw role: ${value}. Expected "all", "index", or "project".`);
}

export function parseInteger(value: string, label = "number"): number {
  if (!/^-?\d+$/.test(value.trim())) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return Number.parseInt(value, 10);
}

export function parsePeriodOptions(start?: string, end?: string): Period | undefined {
  if (Boolean(start) !== Boolean(end)) {
    throw new Error("--start and --end must be provided together.");
  }
  if (!start || !end) return undefined;
  return PeriodSchema.parse({ start, end });
}

export function parseIdentitySpec(raw: string): Identity {
  const trimmed = raw.trim();
  const match = /^(.*)<([^<>]+)>$/.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid author identity "${raw}". Expected format: "Name <email@example.com>"`,
    );
  }
  return IdentitySchema.parse({
    name: match[1]!.trim(),
    email: match[2]!.trim(),
  });
}

export function parseIdentitySpecs(values: string[]): Identity[] {
  return values.map(parseIdentitySpec);
}
