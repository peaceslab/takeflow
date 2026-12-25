/**
 * Seedance 2.0 满血版合规验证（ark-assets）API
 */

import { $post } from "./fetch";
import { requestAssetStatusBatches } from "./assetBatch";
import {
  flowRequestFetchOpts,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";

export type ArkAssetStatus =
  | "uploading"
  | "processing"
  | "approved"
  | "failed"
  | "not_found";

export interface ArkAssetStatusItem {
  assetId: string;
  status: ArkAssetStatus;
  arkAssetUri: string | null;
  errorMessage: string | null;
}

/**
 * 发起满血版合规验证（上传至方舟 AIGC 组审核）
 * POST /api/ark-assets/upload
 *
 * 须按画布项目归属传 scope（团队：teamIdHeaderOverride；个人：omitTeamContext），
 * 避免误用侧栏 workspace 的 X-Team-Id。
 */
export async function uploadArkAsset(
  assetId: string,
  requestScope?: FlowProjectRequestScope,
): Promise<{
  success: boolean;
  message: string;
  recordId?: string;
  arkAssetUri?: string;
  status?: "reviewing";
}> {
  return $post("/ark-assets/upload", { assetId }, flowRequestFetchOpts(requestScope));
}

/**
 * 批量查询满血版合规验证状态（页面加载时恢复）
 * POST /api/ark-assets/batch-status
 * body: { assetIds: string[] }
 */
export async function batchGetArkAssetStatus(
  assetIds: string[],
  requestScope?: FlowProjectRequestScope,
): Promise<{ statuses: ArkAssetStatusItem[] }> {
  const opts = flowRequestFetchOpts(requestScope);
  return requestAssetStatusBatches(assetIds, (batch) =>
    $post<{ statuses: ArkAssetStatusItem[] }>(
      "/ark-assets/batch-status",
      { assetIds: batch },
      opts,
    ),
  );
}
