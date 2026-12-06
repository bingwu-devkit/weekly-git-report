import {
  getIndexedReportAbsolutePath,
  listIndexedReports,
  loadOptionalFeishuConfig,
} from "@weekly-git-report/core";

import { publishSummaryToFeishu } from "./feishu.js";

export interface PublishSavedReportResult {
  reportId: string;
  summaryPath: string;
  published: true;
}

export async function publishSavedReport(id: string): Promise<PublishSavedReportResult> {
  const feishu = await loadOptionalFeishuConfig();
  if (!feishu?.testedAt) {
    throw new Error("飞书配置尚未测试成功。");
  }
  const reports = await listIndexedReports();
  const report = reports.find((item) => item.id === id);
  if (!report || report.kind !== "summary" || report.trashed) {
    throw new Error(`只能推送未移入回收站的 Summary 报告：${id}`);
  }
  const summaryPath = await getIndexedReportAbsolutePath(report.id);
  await publishSummaryToFeishu(feishu, summaryPath);
  return {
    reportId: report.id,
    summaryPath,
    published: true,
  };
}
