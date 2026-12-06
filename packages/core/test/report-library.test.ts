import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { filterIndexedReports } from "@weekly-git-report/shared";

import {
  assertWorkspaceDirectories,
  createSummaryMetadata,
  deleteTrashedReportPermanently,
  getSummaryMetadataFilePath,
  initializeWorkspaceConfig,
  listIndexedReports,
  maskApiKey,
  maskSecretSuffix,
  maskWebhookUrl,
  readIndexedReport,
  restoreTrashedReport,
  trashSummaryReport,
  writeJsonAtomic,
  writeTextAtomic,
} from "../src/index.js";

const tempDirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("shared core extraction (workspace, masking, report library & trash)", () => {
  it("rejects overlapping outputRoot, repositoryCacheRoot, or workDir", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "wgr-core-ws-"));
    tempDirs.push(root);
    vi.spyOn(os, "homedir").mockReturnValue(root);

    expect(() =>
      assertWorkspaceDirectories({
        outputRoot: path.join(root, "reports"),
        repositoryCacheRoot: path.join(root, "reports", "cache"),
        includeEmptyProjects: true,
        identities: [{ name: "Alice", email: "alice@example.com" }],
      }),
    ).toThrow(/不能相同或互相嵌套/);

    expect(() =>
      assertWorkspaceDirectories({
        outputRoot: path.join(root, ".weekly-git-report"),
        repositoryCacheRoot: path.join(root, "cache"),
        includeEmptyProjects: true,
        identities: [{ name: "Alice", email: "alice@example.com" }],
      }),
    ).toThrow(/不能直接使用应用配置目录/);
  });

  it("masks AI keys and Feishu webhook/signing secrets consistently", () => {
    expect(maskApiKey("sk-1234567890abcdef")).toBe("sk-1234••••cdef");
    expect(maskApiKey("abcd")).toBe("••••");
    expect(maskWebhookUrl("https://open.feishu.cn/open-apis/bot/v2/hook/12345678")).toBe(
      "open.feishu.cn/••••5678",
    );
    expect(maskSecretSuffix("supersecret")).toBe("••••cret");
  });

  it("trashes, restores, filters, and permanently deletes summary reports", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "wgr-core-reports-"));
    tempDirs.push(root);
    vi.spyOn(os, "homedir").mockReturnValue(root);
    const outputRoot = path.join(root, "reports");
    const cacheRoot = path.join(root, "cache");

    await initializeWorkspaceConfig({
      outputRoot,
      repositoryCacheRoot: cacheRoot,
      includeEmptyProjects: true,
      identities: [{ name: "Alice", email: "alice@example.com" }],
    });

    const summaryFile = path.join(
      outputRoot,
      "summary",
      "2026",
      "08",
      "2026-08-17_2026-08-23.weekly.md",
    );
    const content = "# 本周周报\n\n- 完成共享层下沉\n";
    const metadata = createSummaryMetadata(
      "weekly",
      { start: "2026-08-17", end: "2026-08-23" },
      content,
      {
        reportId: "rep-1",
        runId: "run-1",
        generator: "external-agent",
        templateRevision: "rev-1",
        rawManifestHash: `sha256:${"a".repeat(64)}`,
      },
    );
    await writeTextAtomic(summaryFile, content);
    await writeJsonAtomic(getSummaryMetadataFilePath(summaryFile), metadata);
    await writeFile(path.join(outputRoot, "summary", "2026", "08", "ignored.txt"), "x");

    const listed = await listIndexedReports({ filter: { kind: "summary" } });
    expect(listed).toHaveLength(1);
    const reportId = listed[0]!.id;

    expect(filterIndexedReports(listed, { reportType: "daily" })).toHaveLength(0);
    expect(filterIndexedReports(listed, { reportType: "weekly", query: "周报" })).toHaveLength(1);

    const doc = await readIndexedReport(reportId, { summaryOnly: true });
    expect(doc.content).toBe(content);

    const trashed = await trashSummaryReport(reportId);
    expect(trashed.trashed).toBe(true);
    expect(await listIndexedReports({ filter: { kind: "summary" } })).toHaveLength(0);
    expect(await listIndexedReports({ trashed: true })).toHaveLength(1);

    const restored = await restoreTrashedReport(trashed.id);
    expect(restored.restoredId).toBe(reportId);
    expect(await listIndexedReports({ filter: { kind: "summary" } })).toHaveLength(1);

    const trashedAgain = await trashSummaryReport(reportId);
    await deleteTrashedReportPermanently(trashedAgain.id);
    expect(await listIndexedReports({ trashed: true })).toHaveLength(0);
  });
});
