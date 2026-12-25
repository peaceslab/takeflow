/**
 * Seedance 2.0 补贴版合规验证（dawnload-assets）API
 */

import { $post } from "./fetch";
import { requestAssetStatusBatches } from "./assetBatch";
import {
  flowRequestFetchOpts,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";

export type DawnloadAssetStatus =
  | "uploading"
  | "processing"
  | "approved"
  | "failed"
  | "not_found";

export interface DawnloadAssetStatusItem {
  assetId: string;
  status: DawnloadAssetStatus;
  dawnloadAssetUri: string | null;
  errorMessage: string | null;
}

/**
 * 发起补贴版合规验证
 * POST /api/dawnload-assets/upload
 */
export async function uploadDawnloadAsset(
  assetId: string,
  requestScope?: FlowProjectRequestScope,
): Promise<{
  success: boolean;
  message: string;
  recordId?: string;
  dawnloadAssetUri?: string;
  status?: "reviewing";
}> {
  return $post(
    "/dawnload-assets/upload",
    { assetId },
    flowRequestFetchOpts(requestScope),
  );
}

/**
 * 批量查询补贴版合规验证状态（页面加载时恢复，单次最多 100 个）
 * POST /api/dawnload-assets/batch-status
 * body: { assetIds: string[] }
 */
export async function batchGetDawnloadAssetStatus(
  assetIds: string[],
  requestScope?: FlowProjectRequestScope,
): Promise<{ statuses: DawnloadAssetStatusItem[] }> {
  const opts = flowRequestFetchOpts(requestScope);
  return requestAssetStatusBatches(assetIds, (batch) =>
    $post<{ statuses: DawnloadAssetStatusItem[] }>(
      "/dawnload-assets/batch-status",
      { assetIds: batch },
      opts,
    ),
  );
}
