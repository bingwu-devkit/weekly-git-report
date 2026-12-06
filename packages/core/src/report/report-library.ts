import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  SUMMARY_DIR_NAME,
  TRASH_DIR_NAME,
  TRASH_MANIFEST_FILE_NAME,
  filterIndexedReports,
} from "@weekly-git-report/shared";
import type {
  Config,
  IndexedReportFile,
  ReportDocument,
  ReportFilterOptions,
} from "@weekly-git-report/shared";

import { loadConfig } from "../config/load-config.js";
import { loadOptionalConfig } from "../config/workspace-config.js";
import { getOutputRoot } from "../utils/path.js";
import { indexReportFiles, indexTrashedReportFiles } from "./report-index.js";
import { getSummaryMetadataFilePath } from "./summary-metadata.js";

export interface ListReportsOptions {
  config?: Config;
  trashed?: boolean;
  filter?: ReportFilterOptions;
}

export async function listIndexedReports(
  options: ListReportsOptions = {},
): Promise<IndexedReportFile[]> {
  const loadedConfig = options.config ?? (await loadOptionalConfig());
  if (!loadedConfig) return [];

  const outputRoot = getOutputRoot(loadedConfig.outputRoot);
  const reports = options.trashed
    ? await indexTrashedReportFiles(outputRoot)
    : await indexReportFiles(outputRoot);
  return options.filter ? filterIndexedReports(reports, options.filter) : reports;
}

export async function readIndexedReport(
  id: string,
  options: { summaryOnly?: boolean } = {},
): Promise<ReportDocument> {
  const config = await loadOptionalConfig();
  if (!config) throw new Error("请先完成全局配置。");

  const outputRoot = getOutputRoot(config.outputRoot);
  const indexed = options.summaryOnly
    ? (await indexReportFiles(outputRoot)).filter((item) => item.kind === "summary")
    : [...(await indexReportFiles(outputRoot)), ...(await indexTrashedReportFiles(outputRoot))];
  const report = indexed.find((item) => item.id === id);
  if (!report) {
    throw new Error(
      options.summaryOnly
        ? `Summary 报告不存在或不允许访问：${id}`
        : `报告不存在或不属于规范报告目录：${id}`,
    );
  }
  const absolutePath = resolveSafeReportPath(outputRoot, report.id);
  return {
    ...report,
    content: await readFile(absolutePath, "utf8"),
  };
}

export async function getIndexedReportAbsolutePath(id: string): Promise<string> {
  const config = await loadOptionalConfig();
  if (!config) throw new Error("请先完成全局配置。");
  return resolveSafeReportPath(getOutputRoot(config.outputRoot), id);
}

export async function trashSummaryReport(id: string): Promise<IndexedReportFile> {
  const config = await loadConfig();
  const outputRoot = getOutputRoot(config.outputRoot);
  const report = (await indexReportFiles(outputRoot)).find((item) => item.id === id);
  if (!report || report.kind !== "summary") {
    throw new Error("只能将 Summary 报告移入回收站。");
  }

  const summaryFile = resolveSafeReportPath(outputRoot, report.id);
  const metadataFile = getSummaryMetadataFilePath(summaryFile);
  const trashDirectory = path.join(
    outputRoot,
    SUMMARY_DIR_NAME,
    TRASH_DIR_NAME,
    `${Date.now()}-${randomUUID()}`,
  );
  await mkdir(path.dirname(trashDirectory), { recursive: true });
  await mkdir(trashDirectory, { recursive: false });
  const markdownName = path.basename(summaryFile);
  const metadataName = path.basename(metadataFile);
  const trashedSummaryFile = path.join(trashDirectory, markdownName);
  const trashedMetadataFile = path.join(trashDirectory, metadataName);
  const hasMetadata = await fileExists(metadataFile);
  try {
    await rename(summaryFile, trashedSummaryFile);
    if (hasMetadata) await rename(metadataFile, trashedMetadataFile);
    await writeFile(
      path.join(trashDirectory, TRASH_MANIFEST_FILE_NAME),
      `${JSON.stringify(
        {
          version: 1,
          originalRelativePath: report.relativePath,
          markdownName,
          ...(hasMetadata ? { metadataName } : {}),
          trashedAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  } catch (error) {
    if (await fileExists(trashedMetadataFile)) await rename(trashedMetadataFile, metadataFile);
    if (await fileExists(trashedSummaryFile)) await rename(trashedSummaryFile, summaryFile);
    await rm(trashDirectory, { recursive: true, force: true });
    throw error;
  }

  const trashedList = await indexTrashedReportFiles(outputRoot);
  const trashedId = path.relative(outputRoot, trashedSummaryFile).replaceAll("\\", "/");
  return trashedList.find((item) => item.id === trashedId) ?? { ...report, trashed: true };
}

export async function restoreTrashedReport(id: string): Promise<{ restoredId: string }> {
  const config = await loadConfig();
  const outputRoot = getOutputRoot(config.outputRoot);
  const report = (await indexTrashedReportFiles(outputRoot)).find((item) => item.id === id);
  if (!report?.trashed || !report.originalRelativePath) {
    throw new Error("回收站报告不存在。");
  }

  const trashedSummaryFile = resolveSafeReportPath(outputRoot, report.id);
  const trashDirectory = path.dirname(trashedSummaryFile);
  const manifest = parseTrashManifest(
    JSON.parse(await readFile(path.join(trashDirectory, TRASH_MANIFEST_FILE_NAME), "utf8")),
  );
  if (manifest.originalRelativePath !== report.originalRelativePath) {
    throw new Error("回收站清单与报告索引不一致。");
  }
  const summaryFile = resolveRestoredSummaryPath(outputRoot, manifest.originalRelativePath);
  if (await fileExists(summaryFile)) {
    throw new Error("原位置已存在同名报告，无法恢复。");
  }
  const metadataFile = getSummaryMetadataFilePath(summaryFile);
  const trashedMetadataFile = manifest.metadataName
    ? path.join(trashDirectory, manifest.metadataName)
    : undefined;
  await mkdir(path.dirname(summaryFile), { recursive: true });
  try {
    await rename(trashedSummaryFile, summaryFile);
    if (trashedMetadataFile && (await fileExists(trashedMetadataFile))) {
      await rename(trashedMetadataFile, metadataFile);
    }
    await rm(trashDirectory, { recursive: true });
  } catch (error) {
    if ((await fileExists(metadataFile)) && trashedMetadataFile) {
      await rename(metadataFile, trashedMetadataFile);
    }
    if (await fileExists(summaryFile)) await rename(summaryFile, trashedSummaryFile);
    throw error;
  }

  return { restoredId: manifest.originalRelativePath };
}

export async function deleteTrashedReportPermanently(id: string): Promise<void> {
  const config = await loadConfig();
  const outputRoot = getOutputRoot(config.outputRoot);
  const report = (await indexTrashedReportFiles(outputRoot)).find((item) => item.id === id);
  if (!report?.trashed) {
    throw new Error("回收站报告不存在。");
  }
  const summaryFile = resolveSafeReportPath(outputRoot, report.id);
  const trashRoot = path.resolve(outputRoot, SUMMARY_DIR_NAME, TRASH_DIR_NAME);
  const trashDirectory = path.dirname(summaryFile);
  const relative = path.relative(trashRoot, trashDirectory);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("拒绝删除回收站目录之外的文件。");
  }
  await rm(trashDirectory, { recursive: true });
}

export function resolveSafeReportPath(outputRoot: string, id: string): string {
  if (!id || path.extname(id).toLowerCase() !== ".md") {
    throw new Error("只能访问报告目录中的 Markdown 文件。");
  }
  const absolutePath = path.resolve(outputRoot, id);
  const relativePath = path.relative(outputRoot, absolutePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error("拒绝访问报告目录之外的文件。");
  }
  return absolutePath;
}

function resolveRestoredSummaryPath(outputRoot: string, relativePath: string): string {
  const normalized = relativePath.replaceAll("\\", "/");
  if (
    !normalized.startsWith(`${SUMMARY_DIR_NAME}/`) ||
    normalized.includes(`/${TRASH_DIR_NAME}/`)
  ) {
    throw new Error("回收站原始路径无效。");
  }
  return resolveSafeReportPath(outputRoot, normalized);
}

function parseTrashManifest(value: unknown): {
  originalRelativePath: string;
  markdownName: string;
  metadataName?: string;
} {
  if (!value || typeof value !== "object") throw new Error("回收站清单无效。");
  const record = value as Record<string, unknown>;
  if (
    record.version !== 1 ||
    typeof record.originalRelativePath !== "string" ||
    typeof record.markdownName !== "string" ||
    path.basename(record.markdownName) !== record.markdownName ||
    (record.metadataName !== undefined &&
      (typeof record.metadataName !== "string" ||
        path.basename(record.metadataName) !== record.metadataName))
  ) {
    throw new Error("回收站清单无效。");
  }
  return {
    originalRelativePath: record.originalRelativePath,
    markdownName: record.markdownName,
    ...(typeof record.metadataName === "string" ? { metadataName: record.metadataName } : {}),
  };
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
