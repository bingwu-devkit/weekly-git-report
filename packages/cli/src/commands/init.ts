import type { Command } from "commander";

import {
  ensureWorkspace,
  getConfigFilePath,
  getInitializationDefaults,
  getProjectsFilePath,
  initializeWorkspaceConfig,
  loadConfigSnapshot,
  loadOptionalConfig,
  updateWorkspaceConfig,
} from "@weekly-git-report/core";
import type { Config, Identity } from "@weekly-git-report/shared";

import { formatConfigHuman } from "../utils/formatters.js";
import { printResult } from "../utils/output.js";
import { collectOption, parseIdentitySpecs } from "../utils/parsers.js";
import { intro, outro, promptOptions, prompts } from "../utils/prompt.js";
import { runAddProjectCommand } from "./projects.js";

export interface InitCommandOptions {
  outputRoot?: string;
  cacheRoot?: string;
  author?: string[];
  includeEmpty?: boolean;
  excludeEmpty?: boolean;
  yes?: boolean;
}

export interface ConfigEditCommandOptions {
  outputRoot?: string;
  cacheRoot?: string;
  force?: boolean;
  author?: string[];
  includeEmpty?: boolean;
  excludeEmpty?: boolean;
  revision?: string;
}

export function registerInitAndConfigCommands(program: Command): void {
  program
    .command("init")
    .description("初始化全局配置、目录和四套报告模板（无参数 TTY 交互，传参数非交互）")
    .option("--output-root <dir>", "报告输出目录")
    .option("--cache-root <dir>", "仓库裸缓存目录")
    .option(
      "--author <identity>",
      '默认 Git 作者，格式 "Name <email>"（可重复）',
      collectOption,
      [],
    )
    .option("--include-empty", "报告包含无提交仓库")
    .option("--exclude-empty", "报告不包含无提交仓库")
    .option("--yes", "使用默认值和自动检测的 Git 身份直接初始化")
    .action(async (options: InitCommandOptions) => {
      await runInitCommand(options);
    });

  const configCmd = program.command("config").description("查看或修改全局配置");

  configCmd
    .command("show")
    .description("查看当前全局配置与 revision")
    .action(async () => {
      await runShowConfigCommand();
    });

  configCmd
    .command("edit")
    .description("编辑全局配置（无参数 TTY 交互，传参数非交互）")
    .option("--output-root <dir>", "报告输出目录")
    .option("--cache-root <dir>", "仓库裸缓存目录（默认锁定，需配合 --force 修改）")
    .option("--force", "允许修改已初始化的仓库缓存目录")
    .option(
      "--author <identity>",
      '替换默认 Git 作者，格式 "Name <email>"（可重复）',
      collectOption,
      [],
    )
    .option("--include-empty", "报告包含无提交仓库")
    .option("--exclude-empty", "报告不包含无提交仓库")
    .option("--revision <rev>", "乐观并发 revision")
    .action(async (options: ConfigEditCommandOptions) => {
      await runEditConfigCommand(options);
    });
}

export async function runShowConfigCommand(): Promise<void> {
  const snapshot = await loadConfigSnapshot();
  printResult({ config: snapshot.config, revision: snapshot.revision }, formatConfigHuman);
}

export async function runInitCommand(options: InitCommandOptions = {}): Promise<void> {
  if (options.includeEmpty && options.excludeEmpty) {
    throw new Error("--include-empty and --exclude-empty cannot be used together.");
  }
  const hasFlags = Boolean(
    options.outputRoot ||
    options.cacheRoot ||
    (options.author && options.author.length > 0) ||
    options.includeEmpty ||
    options.excludeEmpty ||
    options.yes,
  );
  const existing = await loadOptionalConfig();

  if (existing) {
    await ensureWorkspace(existing);
    const snapshot = await loadConfigSnapshot();
    if (hasFlags || !isInteractiveTty()) {
      printResult(
        {
          initialized: true,
          alreadyInitialized: true,
          config: snapshot.config,
          revision: snapshot.revision,
          configFile: getConfigFilePath(),
          projectsFile: getProjectsFilePath(),
        },
        (data) => formatConfigHuman({ config: data.config, revision: data.revision }),
      );
      return;
    }
    console.log(`Configuration already initialized: ${getConfigFilePath()}`);
    console.log(`Default identity: ${formatIdentities(existing.identities)}`);
    return;
  }

  const defaults = await getInitializationDefaults();
  if (hasFlags) {
    const identities =
      options.author && options.author.length > 0
        ? parseIdentitySpecs(options.author)
        : defaults.config.identities;
    if (identities.length === 0) {
      throw new Error(
        'No global Git identity detected. Pass --author "Name <email@example.com>" to initialize.',
      );
    }
    const config: Config = {
      outputRoot: options.outputRoot?.trim() || defaults.config.outputRoot,
      repositoryCacheRoot: options.cacheRoot?.trim() || defaults.config.repositoryCacheRoot,
      includeEmptyProjects: options.includeEmpty
        ? true
        : options.excludeEmpty
          ? false
          : defaults.config.includeEmptyProjects,
      identities,
    };
    const snapshot = await initializeWorkspaceConfig(config);
    printResult(
      {
        initialized: true,
        alreadyInitialized: false,
        config: snapshot.config,
        revision: snapshot.revision,
        configFile: getConfigFilePath(),
        projectsFile: getProjectsFilePath(),
      },
      (data) => formatConfigHuman({ config: data.config, revision: data.revision }),
    );
    return;
  }

  assertInteractive();
  intro("weekly-git-report setup");
  const config = await promptConfig(defaults.config, { allowCacheRootEdit: true });
  const snapshot = await initializeWorkspaceConfig(config);
  console.log(`Config: ${getConfigFilePath()}`);
  console.log(`Projects: ${getProjectsFilePath()}`);
  console.log(`Output root: ${snapshot.config.outputRoot}`);
  outro("Configuration initialized.");

  await promptAddRepository();
}

export async function runEditConfigCommand(options: ConfigEditCommandOptions = {}): Promise<void> {
  if (options.includeEmpty && options.excludeEmpty) {
    throw new Error("--include-empty and --exclude-empty cannot be used together.");
  }
  const hasFlags = Boolean(
    options.outputRoot ||
    options.cacheRoot ||
    (options.author && options.author.length > 0) ||
    options.includeEmpty ||
    options.excludeEmpty ||
    options.revision,
  );
  const current = await loadConfigSnapshot();

  if (hasFlags) {
    if (options.cacheRoot && !options.force) {
      throw new Error(
        "Changing repositoryCacheRoot after initialization is locked to prevent breaking existing caches. Pass --force to override.",
      );
    }
    const next: Config = {
      outputRoot: options.outputRoot?.trim() || current.config.outputRoot,
      repositoryCacheRoot: options.cacheRoot?.trim() || current.config.repositoryCacheRoot,
      includeEmptyProjects: options.includeEmpty
        ? true
        : options.excludeEmpty
          ? false
          : current.config.includeEmptyProjects,
      identities:
        options.author && options.author.length > 0
          ? parseIdentitySpecs(options.author)
          : current.config.identities,
    };
    const snapshot = await updateWorkspaceConfig(next, {
      expectedRevision: options.revision ?? current.revision,
      allowCacheRootChange: Boolean(options.cacheRoot && options.force),
    });
    printResult({ config: snapshot.config, revision: snapshot.revision }, formatConfigHuman);
    return;
  }

  assertInteractive();
  intro("edit global configuration");
  const updated = await promptConfig(current.config, {
    allowCacheRootEdit: Boolean(options.force),
  });
  await updateWorkspaceConfig(updated, {
    expectedRevision: current.revision,
    allowCacheRootChange: Boolean(options.force),
  });
  outro(`Updated ${getConfigFilePath()}`);
}

export async function promptIdentities(
  initial: Identity[] = [],
  label = "Git identity",
): Promise<Identity[]> {
  const identities: Identity[] = [];
  let index = 0;
  let addMore = true;

  while (addMore) {
    const current = initial[index];
    const answer = await prompts(
      [
        {
          type: "text",
          name: "name",
          message: `${label} name`,
          initial: current?.name ?? "",
          validate: (value: string) => (value.trim() ? true : "Name is required"),
        },
        {
          type: "text",
          name: "email",
          message: `${label} email`,
          initial: current?.email ?? "",
          validate: (value: string) =>
            /^\S+@\S+\.\S+$/.test(value.trim()) || "Valid email is required",
        },
      ],
      promptOptions(),
    );
    identities.push({
      name: String(answer.name).trim(),
      email: String(answer.email).trim(),
    });
    index += 1;

    const more = await prompts(
      {
        type: "confirm",
        name: "value",
        message: "Add another identity?",
        initial: index < initial.length,
      },
      promptOptions(),
    );
    addMore = Boolean(more.value);
  }

  return identities;
}

export function isInteractiveTty(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export function assertInteractive(): void {
  if (!isInteractiveTty()) {
    throw new Error("This command requires an interactive terminal.");
  }
}

async function promptAddRepository(): Promise<void> {
  const answer = await prompts(
    {
      type: "confirm",
      name: "add",
      message: "Add a repository now?",
      initial: true,
    },
    promptOptions(),
  );
  if (answer.add) await runAddProjectCommand();
}

async function promptConfig(
  initial: Config,
  options: { allowCacheRootEdit: boolean },
): Promise<Config> {
  const questions: prompts.PromptObject[] = [
    {
      type: "text",
      name: "outputRoot",
      message: "Weekly report output root",
      initial: initial.outputRoot,
      validate: (value: string) => (value.trim() ? true : "Output root is required"),
    },
  ];
  if (options.allowCacheRootEdit) {
    questions.push({
      type: "text",
      name: "repositoryCacheRoot",
      message: "Repository cache root",
      initial: initial.repositoryCacheRoot,
      validate: (value: string) => (value.trim() ? true : "Cache root is required"),
    });
  }
  questions.push({
    type: "confirm",
    name: "includeEmptyProjects",
    message: "Include projects without matching commits?",
    initial: initial.includeEmptyProjects,
  });

  const answer = await prompts(questions, promptOptions());
  const identities = await promptIdentities(initial.identities, "Default Git identity");

  return {
    ...initial,
    outputRoot: String(answer.outputRoot).trim(),
    repositoryCacheRoot: options.allowCacheRootEdit
      ? String(answer.repositoryCacheRoot).trim()
      : initial.repositoryCacheRoot,
    includeEmptyProjects: Boolean(answer.includeEmptyProjects),
    identities,
  };
}

function formatIdentities(identities: Identity[]): string {
  return identities.map((identity) => `${identity.name} <${identity.email}>`).join(", ");
}
