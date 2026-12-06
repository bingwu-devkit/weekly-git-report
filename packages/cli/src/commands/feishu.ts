import type { Command } from "commander";

import {
  clearFeishuConfigurationStatus,
  getFeishuConfigurationStatus,
  loadOptionalFeishuConfig,
  updateFeishuConfiguration,
} from "@weekly-git-report/core";
import type { FeishuConfigurationUpdate } from "@weekly-git-report/shared";
import { testAndSaveFeishuConfiguration } from "@weekly-git-report/workflow";

import { formatSecretStatusHuman } from "../utils/formatters.js";
import { printResult, readOptionalStdin } from "../utils/output.js";
import { promptOptions, prompts } from "../utils/prompt.js";
import { isInteractiveTty } from "./init.js";

export function registerFeishuCommand(program: Command): void {
  const cmd = program.command("feishu").description("管理飞书群自定义机器人配置与连接测试");

  cmd
    .command("configure")
    .description(
      "配置或更新飞书机器人（不接受命令行传密钥；非交互通过 stdin 传入 JSON {webhookUrl?, signingSecret?}）",
    )
    .option("--clear-signing-secret", "移除已配置的签名密钥")
    .action(async (options: { clearSigningSecret?: boolean }) => {
      await runFeishuConfigureCommand(options);
    });

  cmd
    .command("status")
    .description("查看飞书配置状态（仅显示掩码，不回显明文密钥）")
    .action(async () => {
      const status = await getFeishuConfigurationStatus();
      printResult(status, (data) => formatSecretStatusHuman("Feishu", data));
    });

  cmd
    .command("test")
    .description("向飞书机器人发送测试消息并记录测试时间")
    .action(async () => {
      const result = await testAndSaveFeishuConfiguration();
      printResult(result, (data) => formatSecretStatusHuman("Feishu", data.status));
    });

  cmd
    .command("clear")
    .description("清除本地飞书机器人配置")
    .action(async () => {
      const status = await clearFeishuConfigurationStatus();
      printResult(status, (data) => formatSecretStatusHuman("Feishu", data));
    });
}

export async function runFeishuConfigureCommand(
  options: { clearSigningSecret?: boolean } = {},
): Promise<void> {
  const existing = await loadOptionalFeishuConfig();
  let update: FeishuConfigurationUpdate;

  if (options.clearSigningSecret && process.stdin.isTTY) {
    update = { signingSecret: null };
  } else if (isInteractiveTty()) {
    const answer = await prompts(
      [
        {
          type: "password",
          name: "webhookUrl",
          message: existing ? "飞书群机器人 Webhook（留空沿用当前配置）" : "飞书群机器人 Webhook",
          validate: (input: string) =>
            Boolean(input.trim()) || Boolean(existing) || "Webhook is required",
        },
        {
          type: "password",
          name: "signingSecret",
          message: existing?.signingSecret
            ? "签名密钥（留空沿用原值，移除请加 --clear-signing-secret）"
            : "签名密钥（可选）",
        },
      ],
      promptOptions(),
    );
    const webhookUrl = String(answer.webhookUrl ?? "").trim();
    const signingSecret = String(answer.signingSecret ?? "").trim();
    update = {
      ...(webhookUrl ? { webhookUrl } : {}),
      ...(options.clearSigningSecret
        ? { signingSecret: null }
        : signingSecret
          ? { signingSecret }
          : {}),
    };
  } else {
    const stdinRaw = await readOptionalStdin(process.stdin);
    if (!stdinRaw) {
      if (options.clearSigningSecret) {
        update = { signingSecret: null };
      } else {
        throw new Error("Pipe a JSON object with webhookUrl and optional signingSecret to stdin.");
      }
    } else {
      const parsed = JSON.parse(stdinRaw) as Record<string, unknown>;
      update = {
        ...(typeof parsed.webhookUrl === "string" ? { webhookUrl: parsed.webhookUrl } : {}),
        ...(options.clearSigningSecret || parsed.signingSecret === null
          ? { signingSecret: null }
          : typeof parsed.signingSecret === "string"
            ? { signingSecret: parsed.signingSecret }
            : {}),
      };
    }
  }

  const status = await updateFeishuConfiguration(update);
  printResult(status, (data) => formatSecretStatusHuman("Feishu", data));
}
