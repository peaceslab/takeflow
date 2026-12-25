/**
 * 计算节点工具栏 / 标题栏的补贴版合规按钮状态。
 * 与满血版一致：只看 result[0]（节点主展示结果）。
 */

import { parseMediaObjects, type MediaObject } from "@canvas/lib/result-parser";
import type { DawnloadAssetEntry } from "@canvas/stores/dawnloadAssetStore";

export type DawnloadButtonState =
  | "hidden"
  | "idle"
  | "reviewing"
  | "approved"
  | "failed";

function mapStoreStatusToButton(
  storeEntry: DawnloadAssetEntry | undefined,
): DawnloadButtonState | undefined {
  if (!storeEntry) return undefined;
  if (storeEntry.status === "uploading" || storeEntry.status === "processing") {
    return "reviewing";
  }
  if (storeEntry.status === "approved") return "approved";
  if (storeEntry.status === "failed") return "failed";
  return undefined;
}

export function resolveDawnloadComplianceButtonState(
  result: string | undefined,
  getStatus: (assetId: string) => DawnloadAssetEntry | undefined,
): {
  buttonState: DawnloadButtonState;
  assetId: string | undefined;
  targetItem: MediaObject | undefined;
} {
  const mediaObjects = parseMediaObjects(result);
  const firstItem = mediaObjects[0];
  const assetId = firstItem?.assetId;
  const existingUri = firstItem?.dawnloadAssetUri;

  const buttonState: DawnloadButtonState = (() => {
    if (!assetId) return "hidden";
    if (existingUri) return "approved";
    const storeStatus = mapStoreStatusToButton(getStatus(assetId));
    if (storeStatus) return storeStatus;
    return "idle";
  })();

  return { buttonState, assetId, targetItem: firstItem };
}
