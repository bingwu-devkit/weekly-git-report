import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { initializeWorkspaceConfig } from "@weekly-git-report/core";

import { getSanitizedWorkspaceOverview, runWorkspaceDiagnostics } from "../src/workspace.js";

const tempDirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("workspace diagnostics and sanitized overview", () => {
  it("validates all four default templates including custom in deep diagnostics", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "wgr-wf-diag-"));
    tempDirs.push(root);
    vi.spyOn(os, "homedir").mockReturnValue(root);

    await initializeWorkspaceConfig({
      outputRoot: path.join(root, "reports"),
      repositoryCacheRoot: path.join(root, "cache"),
      includeEmptyProjects: true,
      identities: [{ name: "Alice", email: "alice@example.com" }],
    });

    const checks = await runWorkspaceDiagnostics({ deep: true });
    for (const type of ["daily", "weekly", "monthly", "custom"]) {
      const check = checks.find((item) => item.id === `template:${type}`);
      expect(check).toBeDefined();
      expect(check?.status).toBe("ok");
    }

    const overview = await getSanitizedWorkspaceOverview();
    expect(overview.initialized).toBe(true);
    expect(overview.identityCount).toBe(1);
    expect(JSON.stringify(overview)).not.toContain("alice@example.com");
    expect(JSON.stringify(overview)).not.toContain(path.join(root, "reports"));
  });
});
