import { describe, expect, test } from "vitest";

import { createProgram } from "../src/program.js";

describe("CLI command tree", () => {
  test("exposes the 11 desktop-aligned top-level commands and removes legacy commands", () => {
    const program = createProgram();
    const names = program.commands.map((cmd) => cmd.name());

    expect(names).toEqual([
      "init",
      "config",
      "overview",
      "doctor",
      "projects",
      "templates",
      "reports",
      "runs",
      "tasks",
      "ai",
      "feishu",
    ]);
    expect(names).not.toContain("collect");
    expect(names).not.toContain("raw");
    expect(names).not.toContain("summary");
    expect(program.version()).toMatch(/^\d+\.\d+\.\d+/);
  });

  test("registers all expected subcommands on reports, runs, projects, templates, and config", () => {
    const program = createProgram();
    const subcommandsOf = (name: string) =>
      program.commands.find((cmd) => cmd.name() === name)?.commands.map((c) => c.name()) ?? [];

    expect(subcommandsOf("config")).toEqual(["show", "edit"]);
    expect(subcommandsOf("projects")).toEqual([
      "list",
      "inspect",
      "add",
      "edit",
      "remove",
      "enable",
      "disable",
      "import",
      "sync",
    ]);
    expect(subcommandsOf("templates")).toEqual(["init", "read", "preview", "write", "reset"]);
    expect(subcommandsOf("reports")).toEqual([
      "list",
      "read",
      "publish",
      "trash",
      "restore",
      "delete",
    ]);
    expect(subcommandsOf("runs")).toEqual([
      "prepare",
      "complete",
      "fail",
      "generate",
      "draft",
      "approve",
      "regenerate",
      "retry",
      "cancel",
      "publish",
      "list",
      "show",
    ]);
    expect(subcommandsOf("tasks")).toEqual([
      "list",
      "add",
      "edit",
      "remove",
      "enable",
      "disable",
      "schedule",
      "run",
      "execute",
    ]);
    expect(subcommandsOf("ai")).toEqual(["configure", "status", "test", "clear"]);
    expect(subcommandsOf("feishu")).toEqual(["configure", "status", "test", "clear"]);
  });

  test("runs prepare and runs generate expose --template-type", () => {
    const program = createProgram();
    const runsCmd = program.commands.find((cmd) => cmd.name() === "runs")!;
    const prepareOptions = runsCmd.commands
      .find((cmd) => cmd.name() === "prepare")!
      .options.map((o) => o.long);
    const generateOptions = runsCmd.commands
      .find((cmd) => cmd.name() === "generate")!
      .options.map((o) => o.long);

    expect(prepareOptions).toContain("--template-type");
    expect(generateOptions).toContain("--template-type");
    expect(generateOptions).toContain("--auto-save");
    expect(generateOptions).toContain("--allow-empty");
    expect(generateOptions).toContain("--stream");
  });
});
