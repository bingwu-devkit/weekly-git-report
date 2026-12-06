import path from "node:path";

import { ConfigSchema } from "@weekly-git-report/shared";
import type { Config, Identity, RepositoryProject } from "@weekly-git-report/shared";

import { createDefaultConfig } from "./defaults.js";
import { initConfig } from "./init-config.js";
import {
  ConfigNotFoundError,
  loadConfig,
  loadConfigSnapshot,
  writeConfigIfRevision,
} from "./load-config.js";
import { getGlobalGitIdentity } from "../git/git-identity.js";
import {
  ProjectsIndexNotFoundError,
  loadProjectsIndex,
  loadProjectsIndexSnapshot,
  writeProjectsIndexIfRevision,
} from "../manifest/projects-index.js";
import { getWorkDir, normalizeAbsolutePath } from "../utils/path.js";

export interface WorkspaceConfigSnapshot {
  config: Config;
  revision: string;
}

export interface WorkspaceInitializationDefaults {
  config: Config;
  detectedIdentity: Identity | null;
}

export function assertWorkspaceDirectories(config: Config): void {
  const outputRoot = normalizeAbsolutePath(config.outputRoot);
  const cacheRoot = normalizeAbsolutePath(config.repositoryCacheRoot);
  const workDir = normalizeAbsolutePath(getWorkDir());
  if (pathsOverlap(outputRoot, cacheRoot)) {
    throw new Error("报告目录和仓库缓存目录不能相同或互相嵌套。");
  }
  if (samePath(outputRoot, workDir) || samePath(cacheRoot, workDir)) {
    throw new Error("报告目录和仓库缓存目录不能直接使用应用配置目录。");
  }
}

export async function loadOptionalConfig(): Promise<Config | null> {
  try {
    return await loadConfig();
  } catch (error) {
    if (error instanceof ConfigNotFoundError) return null;
    throw error;
  }
}

export async function loadOptionalProjects(): Promise<RepositoryProject[]> {
  try {
    return (await loadProjectsIndex()).projects;
  } catch (error) {
    if (error instanceof ProjectsIndexNotFoundError) return [];
    throw error;
  }
}

export async function getInitializationDefaults(): Promise<WorkspaceInitializationDefaults> {
  const detectedIdentity = await getGlobalGitIdentity();
  const config = createDefaultConfig();
  return {
    config: {
      ...config,
      identities: detectedIdentity ? [detectedIdentity] : [],
    },
    detectedIdentity,
  };
}

export async function ensureWorkspace(config: Config): Promise<void> {
  await initConfig(config, { writeConfig: false });
  try {
    await loadProjectsIndexSnapshot();
  } catch (error) {
    if (!(error instanceof ProjectsIndexNotFoundError)) throw error;
    try {
      await writeProjectsIndexIfRevision({ projects: [] }, null);
    } catch (writeError) {
      try {
        await loadProjectsIndexSnapshot();
      } catch {
        throw writeError;
      }
    }
  }
}

export async function initializeWorkspaceConfig(input: Config): Promise<WorkspaceConfigSnapshot> {
  const config = ConfigSchema.parse(input);
  assertWorkspaceDirectories(config);
  await ensureWorkspace(config);
  const snapshot = await writeConfigIfRevision(config, null);
  return { config: snapshot.config, revision: snapshot.revision };
}

export async function updateWorkspaceConfig(
  input: Config,
  options: {
    expectedRevision?: string;
    allowCacheRootChange?: boolean;
  } = {},
): Promise<WorkspaceConfigSnapshot> {
  const current = await loadConfigSnapshot();
  const nextCacheRoot = options.allowCacheRootChange
    ? input.repositoryCacheRoot
    : current.config.repositoryCacheRoot;
  const config = ConfigSchema.parse({
    ...input,
    repositoryCacheRoot: nextCacheRoot,
  });
  assertWorkspaceDirectories(config);
  await ensureWorkspace(config);
  const snapshot = await writeConfigIfRevision(
    config,
    options.expectedRevision ?? current.revision,
  );
  return { config: snapshot.config, revision: snapshot.revision };
}

function pathsOverlap(left: string, right: string): boolean {
  return isInsideOrSame(left, right) || isInsideOrSame(right, left);
}

function isInsideOrSame(candidate: string, parent: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function samePath(left: string, right: string): boolean {
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}
