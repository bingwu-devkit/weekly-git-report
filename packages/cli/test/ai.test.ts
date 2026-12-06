import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  printResult: vi.fn<(value: unknown) => void>(),
  readOptionalStdin: vi.fn<(stream: NodeJS.ReadableStream) => Promise<string | undefined>>(),
  loadOptionalAiConfig: vi.fn<() => Promise<unknown>>(),
  updateAiConfiguration: vi.fn<(input: unknown) => Promise<unknown>>(),
  getAiConfigurationStatus: vi.fn<() => Promise<unknown>>(),
  clearAiConfigurationStatus: vi.fn<() => Promise<unknown>>(),
  testAndSaveAiConfiguration: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@weekly-git-report/core", () => ({
  clearAiConfigurationStatus: mocks.clearAiConfigurationStatus,
  getAiConfigurationStatus: mocks.getAiConfigurationStatus,
  loadOptionalAiConfig: mocks.loadOptionalAiConfig,
  updateAiConfiguration: mocks.updateAiConfiguration,
}));
vi.mock("@weekly-git-report/workflow", () => ({
  testAndSaveAiConfiguration: mocks.testAndSaveAiConfiguration,
}));
vi.mock("../src/utils/output.js", () => ({
  printResult: mocks.printResult,
  readOptionalStdin: mocks.readOptionalStdin,
}));
vi.mock("../src/utils/prompt.js", () => ({
  promptOptions: vi.fn<() => object>(),
  prompts: vi.fn<(...args: unknown[]) => Promise<Record<string, unknown>>>(),
}));

import { Command } from "commander";
import { registerAiCommand } from "../src/commands/ai.js";

function runAi(args: string[]) {
  const program = new Command();
  program.exitOverride();
  registerAiCommand(program);
  return program.parseAsync(["node", "weekly", "ai", ...args]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadOptionalAiConfig.mockResolvedValue(null);
  mocks.readOptionalStdin.mockResolvedValue("custom-secret\n");
  mocks.updateAiConfiguration.mockResolvedValue({
    configured: true,
    provider: "custom",
    baseUrl: "https://example.com/v1",
    model: "custom-model",
    dataSharingAccepted: true,
    apiKeyMasked: "cust••••cret",
  });
});

describe("weekly ai commands", () => {
  it("非交互模式保存自定义 Base URL、模型和 stdin Key", async () => {
    await runAi([
      "configure",
      "--provider",
      "custom",
      "--base-url",
      "https://example.com/v1/",
      "--model",
      "custom-model",
      "--accept-data-sharing",
    ]);

    expect(mocks.updateAiConfiguration).toHaveBeenCalledWith({
      provider: "custom",
      baseUrl: "https://example.com/v1/",
      model: "custom-model",
      apiKey: "custom-secret",
      dataSharingAccepted: true,
    });
    expect(mocks.printResult).toHaveBeenCalledWith(
      expect.objectContaining({
        configured: true,
        provider: "custom",
        baseUrl: "https://example.com/v1",
        model: "custom-model",
        apiKeyMasked: "cust••••cret",
      }),
      expect.any(Function),
    );
  });

  it("同供应商部分更新模型时可省略 stdin API Key", async () => {
    mocks.loadOptionalAiConfig.mockResolvedValueOnce({
      version: 2,
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      apiKey: "sk-existing-secret",
      dataSharingAcceptedAt: "2026-08-31T00:00:00.000Z",
    });
    mocks.readOptionalStdin.mockResolvedValueOnce(undefined);

    await runAi(["configure", "--model", "gpt-5.4-mini"]);

    expect(mocks.updateAiConfiguration).toHaveBeenCalledWith({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-5.4-mini",
      dataSharingAccepted: true,
    });
  });

  it("调用共享 testAndSaveAiConfiguration 执行连接测试", async () => {
    mocks.testAndSaveAiConfiguration.mockResolvedValueOnce({
      provider: "openai",
      model: "gpt-5.4-mini",
      testedAt: "2026-08-31T02:00:00.000Z",
      status: {
        configured: true,
        provider: "openai",
        model: "gpt-5.4-mini",
        apiKeyMasked: "sk-1••••9999",
        testedAt: "2026-08-31T02:00:00.000Z",
      },
    });

    await runAi(["test"]);

    expect(mocks.testAndSaveAiConfiguration).toHaveBeenCalledOnce();
    expect(mocks.printResult).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "openai",
        model: "gpt-5.4-mini",
      }),
      expect.any(Function),
    );
  });
});
