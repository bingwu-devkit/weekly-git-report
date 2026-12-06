import type { Command } from "commander";

import {
  clearAiConfigurationStatus,
  getAiConfigurationStatus,
  loadOptionalAiConfig,
  updateAiConfiguration,
} from "@weekly-git-report/core";
import { AI_PROVIDER_BASE_URLS } from "@weekly-git-report/shared";
import type { AiProvider } from "@weekly-git-report/shared";
import { testAndSaveAiConfiguration } from "@weekly-git-report/workflow";

import { formatSecretStatusHuman } from "../utils/formatters.js";
import { printResult, readOptionalStdin } from "../utils/output.js";
import { parseAiProvider } from "../utils/parsers.js";
import { promptOptions, prompts } from "../utils/prompt.js";
import { isInteractiveTty } from "./init.js";

export interface AiConfigureOptions {
  provider?: AiProvider;
  baseUrl?: string;
  model?: string;
  acceptDataSharing?: boolean;
}

export function registerAiCommand(program: Command): void {
  const cmd = program.command("ai").description("管理内置 AI 服务配置与连接测试");

  cmd
    .command("configure")
    .description("配置或部分更新 AI 服务（非交互通过 stdin 传入 API Key，更新同供应商时可省略）")
    .option("--provider <provider>", "服务商 (openai|deepseek|custom)", parseAiProvider)
    .option("--base-url <url>", "自定义 OpenAI-compatible API Base URL")
    .option("--model <id>", "模型 ID")
    .option("--accept-data-sharing", "确认将脱敏报告事实发送到所配置 AI 服务")
    .action(async (options: AiConfigureOptions) => {
      await runAiConfigureCommand(options);
    });

  cmd
    .command("status")
    .description("查看 AI 配置状态（仅显示掩码，不回显明文密钥）")
    .action(async () => {
      const status = await getAiConfigurationStatus();
      printResult(status, (data) => formatSecretStatusHuman("AI", data));
    });

  cmd
    .command("test")
    .description("测试当前 AI 连接并记录测试时间")
    .action(async () => {
      const result = await testAndSaveAiConfiguration();
      printResult(result, (data) => formatSecretStatusHuman("AI", data.status));
    });

  cmd
    .command("clear")
    .description("清除本地 AI 配置")
    .action(async () => {
      const status = await clearAiConfigurationStatus();
      printResult(status, (data) => formatSecretStatusHuman("AI", data));
    });
}

export async function runAiConfigureCommand(options: AiConfigureOptions = {}): Promise<void> {
  const existing = await loadOptionalAiConfig();
  let provider = options.provider;
  let baseUrl = options.baseUrl?.trim();
  let model = options.model?.trim();
  let accepted = Boolean(options.acceptDataSharing);
  let apiKey: string | undefined;

  const hasNonInteractiveFlags = Boolean(provider || baseUrl || model || accepted);
  if (!hasNonInteractiveFlags && isInteractiveTty()) {
    const selected = await prompts(
      {
        type: "select",
        name: "provider",
        message: "AI provider",
        choices: [
          { title: "OpenAI", value: "openai" },
          { title: "DeepSeek", value: "deepseek" },
          { title: "Custom OpenAI-compatible service", value: "custom" },
        ],
        initial: existing?.provider === "deepseek" ? 1 : existing?.provider === "custom" ? 2 : 0,
      },
      promptOptions(),
    );
    provider = parseAiProvider(String(selected.provider));

    if (provider === "custom") {
      const answer = await prompts(
        {
          type: "text",
          name: "baseUrl",
          message: "AI API Base URL",
          initial: existing?.provider === "custom" ? existing.baseUrl : "",
          validate: (value: string) => Boolean(value.trim()) || "Base URL is required",
        },
        promptOptions(),
      );
      baseUrl = String(answer.baseUrl).trim();
    }

    const modelAnswer = await prompts(
      {
        type: "text",
        name: "model",
        message: "AI model ID",
        initial: existing?.model ?? "",
        validate: (value: string) => Boolean(value.trim()) || "Model is required",
      },
      promptOptions(),
    );
    model = String(modelAnswer.model).trim();

    const consent = await prompts(
      {
        type: "confirm",
        name: "accepted",
        message: "生成时会将脱敏报告事实发送到你配置的 AI 服务；确认继续？",
        initial: Boolean(existing),
      },
      promptOptions(),
    );
    if (!consent.accepted) throw new Error("Data sharing was not accepted.");
    accepted = true;

    const providerUnchanged = existing?.provider === provider;
    const keyAnswer = await prompts(
      {
        type: "password",
        name: "apiKey",
        message: providerUnchanged
          ? `${provider} API Key（留空沿用当前密钥）`
          : `${provider} API Key`,
        validate: (value: string) =>
          Boolean(value.trim()) || providerUnchanged || "API Key is required",
      },
      promptOptions(),
    );
    const trimmedKey = String(keyAnswer.apiKey ?? "").trim();
    apiKey = trimmedKey || undefined;
  } else {
    provider = provider ?? existing?.provider;
    model = model ?? existing?.model;
    if (!provider || !model) {
      throw new Error(
        "Non-interactive configure requires --provider and --model (or an existing configuration).",
      );
    }
    if (provider !== "custom" && baseUrl) {
      throw new Error("--base-url is only supported with --provider custom.");
    }
    if (provider === "custom" && !baseUrl) {
      baseUrl = existing?.provider === "custom" ? existing.baseUrl : undefined;
    }
    if (provider === "custom" && !baseUrl) {
      throw new Error("Custom provider requires --base-url.");
    }
    if (!accepted && !existing) {
      throw new Error("Non-interactive configure requires --accept-data-sharing.");
    }
    if (existing && existing.provider === provider && !accepted) {
      accepted = true;
    }
    const stdinKey = await readOptionalStdin(process.stdin);
    if (stdinKey !== undefined) {
      apiKey = stdinKey.trim();
    }
    if ((!existing || existing.provider !== provider) && !apiKey) {
      throw new Error("Pipe the API Key to stdin.");
    }
  }

  const resolvedBaseUrl =
    provider === "custom"
      ? baseUrl
      : AI_PROVIDER_BASE_URLS[provider as keyof typeof AI_PROVIDER_BASE_URLS];

  const status = await updateAiConfiguration({
    provider,
    baseUrl: resolvedBaseUrl,
    model,
    ...(apiKey !== undefined ? { apiKey } : {}),
    dataSharingAccepted: accepted,
  });
  printResult(status, (data) => formatSecretStatusHuman("AI", data));
}
