/**
 * 计算节点工具栏 / 标题栏的满血版合规按钮状态。
 * 与白云合规一致：只看 result[0]（节点主展示结果），不因同节点其它结果未合规而保持 idle。
 */

import { parseMediaObjects, type MediaObject } from "@canvas/lib/result-parser";
import type { ArkUploadStatus } from "@canvas/stores/arkAssetStore";

export type ArkButtonState =
  | "hidden"
  | "idle"
  | "reviewing"
  | "approved"
  | "failed";

export function resolveArkComplianceButtonState(
  result: string | undefined,
  getStatus: (assetId: string) => ArkUploadStatus | undefined,
): { buttonState: ArkButtonState; assetId: string | undefined; targetItem: MediaObject | undefined } {
  const mediaObjects = parseMediaObjects(result);
  // 对齐白云：仅以第一张（result[0]）作为节点合规状态与上传目标
  const firstItem = mediaObjects[0];
  const assetId = firstItem?.assetId;
  const existingUri = firstItem?.arkAssetUri;

  const buttonState: ArkButtonState = (() => {
    if (!assetId) return "hidden";
    if (existingUri) return "approved";
    const storeStatus = getStatus(assetId);
    if (storeStatus === "reviewing") return "reviewing";
    if (storeStatus === "approved") return "approved";
    if (storeStatus === "failed") return "failed";
    return "idle";
  })();

  return { buttonState, assetId, targetItem: firstItem };
}
