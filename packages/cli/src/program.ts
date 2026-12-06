import { Command } from "commander";

import { registerAiCommand } from "./commands/ai.js";
import { registerFeishuCommand } from "./commands/feishu.js";
import { registerInitAndConfigCommands } from "./commands/init.js";
import { registerOverviewAndDoctorCommands } from "./commands/overview.js";
import { registerProjectsCommand } from "./commands/projects.js";
import { registerReportsCommand } from "./commands/reports.js";
import { registerRunsCommand } from "./commands/runs.js";
import { registerTasksCommand } from "./commands/tasks.js";
import { registerTemplatesCommand } from "./commands/templates.js";
import { runInteractiveMenu } from "./menu.js";
import { setOutputFormat } from "./utils/output.js";
import { parseOutputFormat } from "./utils/parsers.js";
import { readPackageVersion } from "./utils/version.js";

export function createProgram(): Command {
  const program = new Command();
  const version = readPackageVersion(import.meta.url, "@weekly-git-report/cli");

  program
    .name("weekly")
    .description("Weekly Git Report CLI — 管理仓库、报告库、模板、内置 AI、飞书与定时任务")
    .version(version, "-v, --version", "输出 CLI 版本号")
    .option("--format <format>", "输出格式 (json|human)", parseOutputFormat, "json")
    .showHelpAfterError("(使用 --help 查看完整用法)")
    .hook("preAction", (thisCommand) => {
      const opts = thisCommand.optsWithGlobals<{ format?: "json" | "human" }>();
      setOutputFormat(opts.format ?? "json");
    });

  registerInitAndConfigCommands(program);
  registerOverviewAndDoctorCommands(program);
  registerProjectsCommand(program);
  registerTemplatesCommand(program);
  registerReportsCommand(program);
  registerRunsCommand(program);
  registerTasksCommand(program);
  registerAiCommand(program);
  registerFeishuCommand(program);

  program.action(async () => {
    if (process.stdin.isTTY && process.stdout.isTTY) {
      await runInteractiveMenu();
      return;
    }
    program.outputHelp();
  });

  return program;
}
