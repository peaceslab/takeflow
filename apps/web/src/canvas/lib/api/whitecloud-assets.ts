/**
 * Seedance 2.0 满血版合规验证（whitecloud-assets）API
 */

import { $post } from "./fetch";
import { requestAssetStatusBatches } from "./assetBatch";

export type WhiteCloudAssetStatus =
  | "uploading"
  | "reviewing"
  | "approved"
  | "failed"
  | "not_found";

export interface WhiteCloudAssetStatusItem {
  assetId: string;
  status: WhiteCloudAssetStatus;
  whiteCloudAssetUri: string | null;
  errorMessage: string | null;
}

/**
 * 发起合规验证（上传至平台审核）
 * POST /api/whitecloud-assets/upload
 */
export async function uploadWhiteCloudAsset(assetId: string): Promise<{
  success: boolean;
  message: string;
  recordId?: string;
  whiteCloudAssetUri?: string;
  /** uploading 中（Worker 正在处理）时返回，前端保持 reviewing 状态 */
  status?: "reviewing";
}> {
  return $post("/whitecloud-assets/upload", { assetId });
}

/**
 * 批量查询合规验证状态（页面加载时恢复）
 * POST /api/whitecloud-assets/batch-status
 * body: { assetIds: string[] }
 */
export async function batchGetWhiteCloudAssetStatus(
  assetIds: string[],
): Promise<{ statuses: WhiteCloudAssetStatusItem[] }> {
  return requestAssetStatusBatches(assetIds, (batch) =>
    $post<{ statuses: WhiteCloudAssetStatusItem[] }>(
      "/whitecloud-assets/batch-status",
      { assetIds: batch },
    ),
  );
}
