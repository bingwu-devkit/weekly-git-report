import type { Command } from "commander";

import {
  getDefaultRepositoryPath,
  getRepositoryId,
  getRepositoryName,
  importRepositoryProjects,
  inspectRemoteRepository,
  loadConfig,
  loadProjectsIndexSnapshot,
  normalizeAbsolutePath,
  removeRepositoryProject,
  saveRepositoryProject,
  scanRepositoryFolder,
  setRepositoryEnabled,
} from "@weekly-git-report/core";
import type { Config, Identity, RepositoryProject } from "@weekly-git-report/shared";
import { listProjects, syncProjects } from "@weekly-git-report/workflow";

import { formatProjectsHuman } from "../utils/formatters.js";
import { printOperationResult, printResult } from "../utils/output.js";
import { collectOption, parseIdentitySpecs } from "../utils/parsers.js";
import { intro, outro, promptOptions, prompts } from "../utils/prompt.js";
import { assertInteractive, isInteractiveTty, promptIdentities } from "./init.js";

export interface AddProjectOptions {
  url?: string;
  branch?: string;
  name?: string;
  localPath?: string;
  author?: string[];
  disabled?: boolean;
  revision?: string;
}

export interface EditProjectOptions {
  url?: string;
  branch?: string;
  name?: string;
  localPath?: string;
  author?: string[];
  clearAuthors?: boolean;
  enable?: boolean;
  disable?: boolean;
  revision?: string;
}

export interface RemoveProjectOptions {
  deleteCache?: boolean;
  yes?: boolean;
  revision?: string;
}

export function registerProjectsCommand(program: Command): void {
  const cmd = program.command("projects").description("管理 Git 仓库配置、批量导入与同步");

  cmd
    .command("list")
    .description("列出已配置仓库及其本地缓存运行状态")
    .action(async () => {
      await runListProjectsCommand();
    });

  cmd
    .command("inspect <url>")
    .description("检查远程仓库分支并返回建议的 ID、名称与缓存路径")
    .action(async (url: string) => {
      const config = await loadConfig();
      const remote = await inspectRemoteRepository(url, { timeoutMs: 30_000 });
      if (remote.branches.length === 0) throw new Error("Remote repository has no branches.");
      const details = {
        ...remote,
        suggestedId: getRepositoryId(url),
        suggestedName: getRepositoryName(url),
        suggestedLocalPath: getDefaultRepositoryPath(config, url),
      };
      printResult(details, (data) =>
        [
          `Suggested ID: ${data.suggestedId}`,
          `Suggested Name: ${data.suggestedName}`,
          `Default Branch: ${data.defaultBranch ?? data.branches[0] ?? "n/a"}`,
          `Branches: ${data.branches.join(", ")}`,
          `Suggested Path: ${data.suggestedLocalPath}`,
        ].join("\n"),
      );
    });

  cmd
    .command("add")
    .description("添加并同步远程仓库（无参数 TTY 交互，传 --url 非交互）")
    .option("--url <url>", "远程仓库 URL")
    .option("--branch <branch>", "采集分支（省略时使用远程默认分支）")
    .option("--name <name>", "仓库显示名称")
    .option("--local-path <path>", "独立裸缓存路径")
    .option("--author <identity>", '仓库专属作者，格式 "Name <email>"（可重复）', collectOption, [])
    .option("--disabled", "添加为停用状态")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (options: AddProjectOptions) => {
      await runAddProjectCommand(options);
    });

  cmd
    .command("edit [idOrName]")
    .description("编辑已配置仓库并重新同步（无参数 TTY 交互，传参数非交互）")
    .option("--url <url>", "新的远程仓库 URL")
    .option("--branch <branch>", "新的采集分支")
    .option("--name <name>", "新的仓库显示名称")
    .option("--local-path <path>", "新的独立裸缓存路径")
    .option(
      "--author <identity>",
      '设置仓库专属作者，格式 "Name <email>"（可重复）',
      collectOption,
      [],
    )
    .option("--clear-authors", "清除仓库专属作者，改回继承全局身份")
    .option("--enable", "启用仓库")
    .option("--disable", "停用仓库")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (idOrName: string | undefined, options: EditProjectOptions) => {
      await runEditProjectCommand(idOrName, options);
    });

  cmd
    .command("remove [idOrName]")
    .description("删除仓库配置，可选同时删除本地裸缓存")
    .option("--delete-cache", "同时永久删除本地裸仓库缓存")
    .option("--yes", "非交互确认删除（配合 --delete-cache 时必填）")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (idOrName: string | undefined, options: RemoveProjectOptions) => {
      await runRemoveProjectCommand(idOrName, options);
    });

  cmd
    .command("enable <idOrName>")
    .description("启用指定仓库")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (idOrName: string, options: { revision?: string }) => {
      await runSetProjectEnabledCommand(idOrName, true, options.revision);
    });

  cmd
    .command("disable <idOrName>")
    .description("停用指定仓库")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (idOrName: string, options: { revision?: string }) => {
      await runSetProjectEnabledCommand(idOrName, false, options.revision);
    });

  cmd
    .command("import [folder]")
    .description("扫描本地文件夹并批量导入远程仓库")
    .option("--all", "非交互导入扫描到的全部可用仓库")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (folder: string | undefined, options: { all?: boolean; revision?: string }) => {
      await runImportProjectsCommand({ folder, all: options.all, revision: options.revision });
    });

  cmd
    .command("sync [idOrName]")
    .description("同步全部或指定的已启用仓库")
    .option("--project <idOrName>", "指定仓库 ID 或名称（可重复）", collectOption, [])
    .option("--all", "同步所有已启用仓库")
    .action(async (idOrName: string | undefined, options: { project: string[]; all?: boolean }) => {
      await runSyncProjectsCommand({
        idOrName,
        projects: options.project,
        all: options.all,
      });
    });
}

export async function runListProjectsCommand(): Promise<void> {
  printResult(await listProjects({}), formatProjectsHuman);
}

export async function runAddProjectCommand(options: AddProjectOptions = {}): Promise<void> {
  const config = await loadConfig();
  const snapshot = await loadProjectsIndexSnapshot();
  const hasFlags = Boolean(
    options.url ||
    options.branch ||
    options.name ||
    options.localPath ||
    (options.author && options.author.length > 0) ||
    options.disabled ||
    options.revision,
  );

  if (hasFlags) {
    if (!options.url?.trim()) {
      throw new Error("Non-interactive projects add requires --url.");
    }
    const url = options.url.trim();
    const remote = await inspectRemoteRepository(url, { timeoutMs: 30_000 });
    if (remote.branches.length === 0) throw new Error("Remote repository has no branches.");
    const branch = options.branch?.trim() || remote.defaultBranch || remote.branches[0]!;
    if (!remote.branches.includes(branch)) {
      throw new Error(
        `Branch "${branch}" not found on remote. Available: ${remote.branches.join(", ")}`,
      );
    }
    const authors =
      options.author && options.author.length > 0 ? parseIdentitySpecs(options.author) : undefined;
    const project: RepositoryProject = {
      id: getRepositoryId(url),
      name: options.name?.trim() || getRepositoryName(url),
      url,
      branch,
      localPath: normalizeAbsolutePath(
        options.localPath?.trim() || getDefaultRepositoryPath(config, url),
      ),
      ...(authors ? { authors } : {}),
      enabled: !options.disabled,
    };
    const saved = await saveRepositoryProject({
      project,
      expectedRevision: options.revision ?? snapshot.revision,
    });
    printResult(
      { project, revision: saved.revision },
      (data) => `Added ${data.project.name} (${data.project.branch}): ${data.project.localPath}`,
    );
    return;
  }

  assertInteractive();
  intro("add repository");
  const repository = await promptProject(config);
  await confirmProject(repository);
  await saveRepositoryProject({
    project: repository,
    expectedRevision: snapshot.revision,
  });
  outro(`Added ${repository.name}: ${repository.localPath}`);
}

export async function runEditProjectCommand(
  idOrName?: string,
  options: EditProjectOptions = {},
): Promise<void> {
  if (options.enable && options.disable) {
    throw new Error("--enable and --disable cannot be used together.");
  }
  if (options.clearAuthors && options.author && options.author.length > 0) {
    throw new Error("--clear-authors cannot be combined with --author.");
  }
  const config = await loadConfig();
  const snapshot = await loadProjectsIndexSnapshot();
  const hasFlags = Boolean(
    options.url ||
    options.branch ||
    options.name ||
    options.localPath ||
    (options.author && options.author.length > 0) ||
    options.clearAuthors ||
    options.enable ||
    options.disable ||
    options.revision,
  );

  if (idOrName && hasFlags) {
    const current = findProjectByIdOrName(snapshot.index.projects, idOrName);
    const url = options.url?.trim() || current.url;
    const branch = options.branch?.trim() || current.branch;
    const authors = options.clearAuthors
      ? undefined
      : options.author && options.author.length > 0
        ? parseIdentitySpecs(options.author)
        : current.authors;
    const project: RepositoryProject = {
      id: getRepositoryId(url),
      name: options.name?.trim() || current.name,
      url,
      branch,
      localPath: normalizeAbsolutePath(options.localPath?.trim() || current.localPath),
      ...(authors ? { authors } : {}),
      enabled: options.enable ? true : options.disable ? false : current.enabled,
    };
    const saved = await saveRepositoryProject({
      project,
      currentId: current.id,
      expectedRevision: options.revision ?? snapshot.revision,
    });
    printResult({ project, revision: saved.revision }, (data) => `Updated ${data.project.name}`);
    return;
  }

  assertInteractive();
  const current = idOrName
    ? findProjectByIdOrName(snapshot.index.projects, idOrName)
    : await selectProject(snapshot.index.projects, "Repository to edit");
  const repository = await promptProject(config, current);
  await confirmProject(repository);
  await saveRepositoryProject({
    project: repository,
    currentId: current.id,
    expectedRevision: snapshot.revision,
  });
  outro(`Updated ${repository.name}`);
}

export async function runRemoveProjectCommand(
  idOrName?: string,
  options: RemoveProjectOptions = {},
): Promise<void> {
  const config = await loadConfig();
  const snapshot = await loadProjectsIndexSnapshot();

  if (idOrName) {
    const repository = findProjectByIdOrName(snapshot.index.projects, idOrName);
    const deleteCache = Boolean(options.deleteCache);
    if (deleteCache && !options.yes) {
      if (!isInteractiveTty()) {
        throw new Error("Non-interactive projects remove --delete-cache requires --yes.");
      }
      const confirmAnswer = await prompts(
        {
          type: "confirm",
          name: "remove",
          message: `Permanently delete ${repository.localPath} and remove ${repository.name}?`,
          initial: false,
        },
        promptOptions(),
      );
      if (!confirmAnswer.remove) throw new Error("Operation cancelled.");
    }
    const saved = await removeRepositoryProject({
      id: repository.id,
      deleteCache,
      expectedRevision: options.revision ?? snapshot.revision,
      config,
    });
    printResult(
      {
        removed: repository.id,
        name: repository.name,
        deletedCache: deleteCache,
        revision: saved.revision,
      },
      (data) =>
        data.deletedCache
          ? `Removed ${data.name} and deleted cache.`
          : `Removed ${data.name} from projects.json.`,
    );
    return;
  }

  assertInteractive();
  const repository = await selectProject(snapshot.index.projects, "Repository to remove");
  const cacheAnswer = await prompts(
    {
      type: "confirm",
      name: "deleteCache",
      message: "Also permanently delete the bare Git cache?",
      initial: false,
    },
    promptOptions(),
  );
  const deleteCache = Boolean(cacheAnswer.deleteCache);
  const confirmAnswer = await prompts(
    {
      type: "confirm",
      name: "remove",
      message: deleteCache
        ? `Permanently delete ${repository.localPath} and remove ${repository.name}?`
        : `Remove ${repository.name} from projects.json? Local files will be kept.`,
      initial: false,
    },
    promptOptions(),
  );
  if (!confirmAnswer.remove) return;

  await removeRepositoryProject({
    id: repository.id,
    deleteCache,
    expectedRevision: snapshot.revision,
    config,
  });
  outro(
    deleteCache
      ? `Removed configuration and cache: ${repository.localPath}`
      : `Removed configuration. Repository kept at ${repository.localPath}`,
  );
}

export async function runSetProjectEnabledCommand(
  idOrName: string,
  enabled: boolean,
  revision?: string,
): Promise<void> {
  const snapshot = await loadProjectsIndexSnapshot();
  const current = findProjectByIdOrName(snapshot.index.projects, idOrName);
  const saved = await setRepositoryEnabled(current.id, enabled, revision ?? snapshot.revision);
  const updated = saved.index.projects.find((item) => item.id === current.id);
  printResult(
    { project: updated, revision: saved.revision },
    (data) => `${enabled ? "Enabled" : "Disabled"} ${data.project?.name ?? current.name}`,
  );
}

export async function runSyncProjectsCommand(
  options: { idOrName?: string; projects?: string[]; all?: boolean } = {},
): Promise<void> {
  const selectedIds = [...(options.projects ?? [])];
  if (options.idOrName) selectedIds.push(options.idOrName);
  if (options.all && selectedIds.length > 0) {
    throw new Error("--all cannot be combined with specific projects.");
  }

  let projectIds = options.all ? [] : selectedIds;
  const explicit = Boolean(options.all || selectedIds.length > 0);

  if (!explicit && isInteractiveTty()) {
    const { projects } = await listProjects({});
    const enabledProjects = projects.filter((project) => project.enabled);
    if (enabledProjects.length > 1) {
      const answer = await prompts(
        {
          type: "select",
          name: "id",
          message: "Repositories to sync",
          choices: [
            { title: "All enabled repositories", value: "*" },
            ...enabledProjects.map((project) => ({
              title: project.name,
              value: project.id,
            })),
          ],
        },
        promptOptions(),
      );
      if (answer.id !== "*") projectIds = [String(answer.id)];
    }
  }

  printOperationResult(await syncProjects({ projectIds }), (data) =>
    [
      `Synced ${data.projectCount} repositories.`,
      ...data.errors.map(
        (err) => `Error (${err.name ?? err.projectId ?? "unknown"}): ${err.message}`,
      ),
    ].join("\n"),
  );
}

export async function runImportProjectsCommand(
  options: { folder?: string; all?: boolean; revision?: string } = {},
): Promise<void> {
  const interactive = isInteractiveTty();
  if (!interactive && (!options.folder || !options.all)) {
    throw new Error("Non-interactive import requires a folder and --all.");
  }

  const folder = options.folder ?? (await promptImportFolder());
  const [config, snapshot, scan] = await Promise.all([
    loadConfig(),
    loadProjectsIndexSnapshot(),
    scanRepositoryFolder(folder),
  ]);
  const prepared = await prepareImportCandidates(
    scan.repositories,
    config,
    snapshot.index.projects,
  );
  const ready = prepared.filter(
    (candidate): candidate is PreparedImportCandidate & { project: RepositoryProject } =>
      Boolean(candidate.project),
  );
  if (interactive) {
    console.error(
      `Scanned ${scan.repositories.length} repositories: ${ready.length} ready, ${prepared.length - ready.length} skipped.`,
    );
    for (const candidate of prepared.filter((item) => !item.project)) {
      console.error(`Skipped ${candidate.sourcePath}: ${candidate.message}`);
    }
    for (const warning of scan.warnings) {
      console.error(`Warning ${warning.path}: ${warning.message}`);
    }
  }
  const selectedIds = options.all
    ? new Set(ready.map((candidate) => candidate.project.id))
    : await promptImportSelection(ready);
  const selected = ready
    .map((candidate) => candidate.project)
    .filter((project): project is RepositoryProject =>
      Boolean(project && selectedIds.has(project.id)),
    );

  if (interactive && selected.length > 0 && !options.all) {
    const confirmation = await prompts(
      {
        type: "confirm",
        name: "value",
        message: `Sync and add ${selected.length} repositories?`,
        initial: true,
      },
      promptOptions(),
    );
    if (!confirmation.value) throw new Error("Operation cancelled.");
  }

  const result = await importRepositoryProjects({
    projects: selected,
    expectedRevision: options.revision ?? snapshot.revision,
  });
  const skipped = prepared
    .filter((candidate) => !candidate.project || !selectedIds.has(candidate.project.id))
    .map((candidate) => ({
      path: candidate.sourcePath,
      reason: candidate.message ?? "Not selected.",
    }));
  printOperationResult(
    {
      root: scan.root,
      scanned: scan.repositories.length,
      selected: selected.length,
      added: result.added.map((project) => ({
        id: project.id,
        name: project.name,
        branch: project.branch,
        path: project.localPath,
      })),
      skipped,
      warnings: scan.warnings,
      errors: result.errors,
      revision: result.snapshot.revision,
    },
    (data) =>
      `Scanned ${data.scanned} repositories, added ${data.added.length}, skipped ${data.skipped.length}, errors ${data.errors.length}.`,
  );
}

function findProjectByIdOrName(projects: RepositoryProject[], idOrName: string): RepositoryProject {
  const found = projects.find((item) => item.id === idOrName || item.name === idOrName);
  if (!found) throw new Error(`Repository not found: ${idOrName}`);
  return found;
}

interface PreparedImportCandidate {
  sourcePath: string;
  project?: RepositoryProject;
  message?: string;
}

async function prepareImportCandidates(
  discoveries: Array<{ sourcePath: string; originUrl?: string }>,
  config: Config,
  existing: RepositoryProject[],
): Promise<PreparedImportCandidate[]> {
  const candidates = new Array<PreparedImportCandidate>(discoveries.length);
  const knownIds = new Set(existing.map((project) => project.id));
  let nextIndex = 0;
  let completed = 0;
  await Promise.all(
    Array.from({ length: Math.min(3, discoveries.length) }, async () => {
      while (nextIndex < discoveries.length) {
        const index = nextIndex;
        nextIndex += 1;
        const discovery = discoveries[index];
        if (!discovery) continue;
        if (!discovery.originUrl) {
          candidates[index] = {
            sourcePath: discovery.sourcePath,
            message: "Origin remote is missing.",
          };
        } else {
          try {
            const remote = await inspectRemoteRepository(discovery.originUrl, {
              timeoutMs: 30_000,
            });
            const branch = remote.defaultBranch ?? remote.branches[0];
            if (!branch) throw new Error("Remote repository has no branches.");
            const id = getRepositoryId(discovery.originUrl);
            if (knownIds.has(id)) {
              candidates[index] = {
                sourcePath: discovery.sourcePath,
                message: "Repository is already configured or duplicated in this import.",
              };
            } else {
              knownIds.add(id);
              const name = getRepositoryName(discovery.originUrl);
              candidates[index] = {
                sourcePath: discovery.sourcePath,
                project: {
                  id,
                  name,
                  url: discovery.originUrl,
                  branch,
                  localPath: getDefaultRepositoryPath(config, discovery.originUrl, name),
                  enabled: true,
                },
              };
            }
          } catch (error) {
            candidates[index] = {
              sourcePath: discovery.sourcePath,
              message: error instanceof Error ? error.message : String(error),
            };
          }
        }
        completed += 1;
        console.error(`Validated repositories: ${completed}/${discoveries.length}`);
      }
    }),
  );
  return candidates;
}

async function promptImportFolder(): Promise<string> {
  const answer = await prompts(
    {
      type: "text",
      name: "folder",
      message: "Folder to scan",
      validate: (value: string) => (value.trim() ? true : "Folder is required"),
    },
    promptOptions(),
  );
  return String(answer.folder).trim();
}

async function promptImportSelection(
  candidates: Array<PreparedImportCandidate & { project: RepositoryProject }>,
): Promise<Set<string>> {
  if (candidates.length === 0) return new Set();
  const answer = await prompts(
    {
      type: "multiselect",
      name: "ids",
      message: "Repositories to import",
      choices: candidates.map((candidate) => ({
        title: `${candidate.project.name} (${candidate.project.branch})`,
        description: candidate.project.url,
        value: candidate.project.id,
        selected: true,
      })),
    },
    promptOptions(),
  );
  return new Set(Array.isArray(answer.ids) ? answer.ids.map(String) : []);
}

async function promptProject(
  config: Config,
  initial?: RepositoryProject,
): Promise<RepositoryProject> {
  const urlAnswer = await prompts(
    {
      type: "text",
      name: "url",
      message: "Repository URL",
      initial: initial?.url ?? "",
      validate: (value: string) => (value.trim() ? true : "Repository URL is required"),
    },
    promptOptions(),
  );
  const url = String(urlAnswer.url).trim();
  console.error("Checking remote repository...");
  const remote = await inspectRemoteRepository(url);
  if (remote.branches.length === 0) throw new Error("Remote repository has no branches.");

  const defaultBranch = initial?.branch ?? remote.defaultBranch ?? remote.branches[0];
  const answer = await prompts(
    [
      {
        type: "select",
        name: "branch",
        message: "Branch",
        choices: remote.branches.map((branch) => ({
          title: branch,
          value: branch,
        })),
        initial: Math.max(0, remote.branches.indexOf(defaultBranch ?? "")),
      },
      {
        type: "text",
        name: "name",
        message: "Repository name",
        initial: initial?.name ?? getRepositoryName(url),
        validate: (value: string) => (value.trim() ? true : "Name is required"),
      },
      {
        type: "text",
        name: "localPath",
        message: "Local path",
        initial: initial?.localPath ?? getDefaultRepositoryPath(config, url),
        validate: (value: string) => (value.trim() ? true : "Local path is required"),
      },
      {
        type: "confirm",
        name: "inheritAuthors",
        message: "Use global Git identities?",
        initial: initial?.authors === undefined,
      },
      {
        type: "confirm",
        name: "enabled",
        message: "Enable this repository?",
        initial: initial?.enabled ?? true,
      },
    ],
    promptOptions(),
  );
  const authors = answer.inheritAuthors
    ? undefined
    : await promptIdentities(initial?.authors ?? [], "Repository Git identity");

  return {
    id: getRepositoryId(url),
    name: String(answer.name).trim(),
    url,
    branch: String(answer.branch),
    localPath: normalizeAbsolutePath(String(answer.localPath).trim()),
    ...(authors ? { authors } : {}),
    enabled: Boolean(answer.enabled),
  };
}

async function selectProject(
  projects: RepositoryProject[],
  message: string,
): Promise<RepositoryProject> {
  if (projects.length === 0) throw new Error("No repositories configured.");
  const answer = await prompts(
    {
      type: "select",
      name: "id",
      message,
      choices: projects.map((project) => ({
        title: `${project.name} (${project.branch})`,
        value: project.id,
      })),
    },
    promptOptions(),
  );
  const project = projects.find((item) => item.id === answer.id);
  if (!project) throw new Error("Repository not found.");
  return project;
}

async function confirmProject(project: RepositoryProject): Promise<void> {
  console.log(`URL: ${project.url}`);
  console.log(`Branch: ${project.branch}`);
  console.log(`Local path: ${project.localPath}`);
  console.log(`Authors: ${formatAuthors(project.authors)}`);
  const answer = await prompts(
    {
      type: "confirm",
      name: "confirm",
      message: "Save and sync this repository?",
      initial: true,
    },
    promptOptions(),
  );
  if (!answer.confirm) throw new Error("Operation cancelled.");
}

function formatAuthors(authors: Identity[] | undefined): string {
  if (!authors) return "global identities";
  return authors.map((author) => `${author.name} <${author.email}>`).join(", ");
}
