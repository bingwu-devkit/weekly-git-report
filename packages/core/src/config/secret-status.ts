import {
  AI_PROVIDER_BASE_URLS,
  AiConfigSchema,
  FeishuConfigSchema,
} from "@weekly-git-report/shared";
import type {
  AiConfigurationUpdate,
  FeishuConfigurationUpdate,
  SecretConfigurationStatus,
} from "@weekly-git-report/shared";

import {
  clearAiConfig,
  clearFeishuConfig,
  loadOptionalAiConfig,
  loadOptionalFeishuConfig,
  saveAiConfig,
  saveFeishuConfig,
} from "./automation-config.js";

export function maskApiKey(value: string): string {
  const suffix = value.slice(-4);
  if (value.length <= 4) return "••••";
  if (value.length <= 8) return `••••${suffix}`;
  const prefixLength = Math.min(7, value.length - 8);
  return `${value.slice(0, prefixLength)}••••${suffix}`;
}

export function maskWebhookUrl(value: string): string {
  const url = new URL(value);
  return `${url.host}/••••${value.slice(-4)}`;
}

export function maskSecretSuffix(value: string): string {
  return value.length <= 4 ? "••••" : `••••${value.slice(-4)}`;
}

export async function getAiConfigurationStatus(): Promise<SecretConfigurationStatus> {
  const config = await loadOptionalAiConfig();
  return config
    ? {
        configured: true,
        provider: config.provider,
        baseUrl: config.baseUrl,
        model: config.model,
        dataSharingAccepted: true,
        apiKeyMasked: maskApiKey(config.apiKey),
        ...(config.testedAt ? { testedAt: config.testedAt } : {}),
      }
    : { configured: false };
}

export async function updateAiConfiguration(
  input: AiConfigurationUpdate,
): Promise<SecretConfigurationStatus> {
  const current = await loadOptionalAiConfig();
  const providerChanged = current?.provider !== input.provider;
  if (input.provider !== "custom" && input.baseUrl && input.baseUrl.trim()) {
    const expectedBaseUrl =
      AI_PROVIDER_BASE_URLS[input.provider as keyof typeof AI_PROVIDER_BASE_URLS];
    if (input.baseUrl.trim().replace(/\/+$/, "") !== expectedBaseUrl) {
      throw new Error("--base-url is only supported with custom provider.");
    }
  }
  const baseUrl =
    input.provider === "custom"
      ? (input.baseUrl ?? current?.baseUrl ?? "")
      : AI_PROVIDER_BASE_URLS[input.provider as keyof typeof AI_PROVIDER_BASE_URLS];
  const parsedConnection = AiConfigSchema.pick({ baseUrl: true, model: true }).parse({
    baseUrl,
    model: input.model,
  });
  const apiKey = input.apiKey === undefined ? undefined : input.apiKey.trim();
  if (!current && !apiKey) throw new Error("API Key 不能为空。");
  if (providerChanged && !apiKey) throw new Error("切换供应商后必须填写新的 API Key。");
  if (input.apiKey !== undefined && !apiKey) throw new Error("API Key 不能为空。");
  if (!input.dataSharingAccepted) throw new Error("请先确认 AI 数据共享说明。");
  const nextApiKey = apiKey ?? current?.apiKey;
  if (!nextApiKey) throw new Error("API Key 不能为空。");
  const changed =
    !current ||
    providerChanged ||
    parsedConnection.baseUrl !== current.baseUrl ||
    parsedConnection.model !== current.model ||
    nextApiKey !== current.apiKey;
  await saveAiConfig(
    AiConfigSchema.parse({
      version: 2,
      provider: input.provider,
      baseUrl: parsedConnection.baseUrl,
      model: parsedConnection.model,
      apiKey: nextApiKey,
      dataSharingAcceptedAt:
        !current || providerChanged ? new Date().toISOString() : current.dataSharingAcceptedAt,
      ...(!changed && current?.testedAt ? { testedAt: current.testedAt } : {}),
    }),
  );
  return getAiConfigurationStatus();
}

export async function clearAiConfigurationStatus(): Promise<SecretConfigurationStatus> {
  await clearAiConfig();
  return getAiConfigurationStatus();
}

export async function getFeishuConfigurationStatus(): Promise<SecretConfigurationStatus> {
  const config = await loadOptionalFeishuConfig();
  return config
    ? {
        configured: true,
        signingEnabled: Boolean(config.signingSecret),
        webhookUrlMasked: maskWebhookUrl(config.webhookUrl),
        ...(config.signingSecret
          ? { signingSecretMasked: maskSecretSuffix(config.signingSecret) }
          : {}),
        ...(config.testedAt ? { testedAt: config.testedAt } : {}),
      }
    : { configured: false };
}

export async function updateFeishuConfiguration(
  input: FeishuConfigurationUpdate,
): Promise<SecretConfigurationStatus> {
  const current = await loadOptionalFeishuConfig();
  const webhookUrl = input.webhookUrl === undefined ? current?.webhookUrl : input.webhookUrl.trim();
  if (!webhookUrl) throw new Error("Webhook 不能为空。");
  if (typeof input.signingSecret === "string" && !input.signingSecret.trim()) {
    throw new Error("签名密钥不能为空；如需移除，请使用移除操作。");
  }
  const signingSecret =
    input.signingSecret === null
      ? undefined
      : input.signingSecret === undefined
        ? current?.signingSecret
        : input.signingSecret.trim();
  const changed =
    !current || webhookUrl !== current.webhookUrl || signingSecret !== current.signingSecret;
  await saveFeishuConfig(
    FeishuConfigSchema.parse({
      version: 1,
      webhookUrl,
      ...(signingSecret ? { signingSecret } : {}),
      ...(!changed && current?.testedAt ? { testedAt: current.testedAt } : {}),
    }),
  );
  return getFeishuConfigurationStatus();
}

export async function clearFeishuConfigurationStatus(): Promise<SecretConfigurationStatus> {
  await clearFeishuConfig();
  return getFeishuConfigurationStatus();
}
