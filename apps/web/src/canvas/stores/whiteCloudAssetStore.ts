/**
 * Seedance 2.0 满血版合规验证状态 Store
 *
 * 维护 assetId → 上传状态 的内存映射，供节点工具栏实时展示按钮状态。
 * 真正的持久化状态在 whitecloud_assets 表和 assets.whitecloud_asset_uri 字段。
 */

import { create } from "zustand";

export type WhiteCloudUploadStatus =
  | "reviewing"   // 审核中
  | "approved"    // 已通过
  | "failed";     // 失败

interface WhiteCloudAssetState {
  /** assetId → 合规验证状态 */
  statusMap: Map<string, WhiteCloudUploadStatus>;

  /** 设置单个资产状态 */
  setStatus: (assetId: string, status: WhiteCloudUploadStatus) => void;

  /** 批量设置状态（页面加载时恢复） */
  setStatuses: (entries: Array<{ assetId: string; status: WhiteCloudUploadStatus }>) => void;

  /** 获取单个资产状态 */
  getStatus: (assetId: string) => WhiteCloudUploadStatus | undefined;

  /** 清除单个资产状态 */
  clearStatus: (assetId: string) => void;
}

export const useWhiteCloudAssetStore = create<WhiteCloudAssetState>((set, get) => ({
  statusMap: new Map(),

  setStatus: (assetId, status) =>
    set((state) => {
      const next = new Map(state.statusMap);
      next.set(assetId, status);
      return { statusMap: next };
    }),

  setStatuses: (entries) =>
    set((state) => {
      const next = new Map(state.statusMap);
      for (const { assetId, status } of entries) {
        next.set(assetId, status);
      }
      return { statusMap: next };
    }),

  getStatus: (assetId) => get().statusMap.get(assetId),

  clearStatus: (assetId) =>
    set((state) => {
      const next = new Map(state.statusMap);
      next.delete(assetId);
      return { statusMap: next };
    }),
}));
