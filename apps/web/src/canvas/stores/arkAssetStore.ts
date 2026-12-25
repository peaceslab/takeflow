/**
 * Seedance 2.0 满血版合规验证状态 Store
 */

import { create } from "zustand";

export type ArkUploadStatus = "reviewing" | "approved" | "failed";

interface ArkAssetState {
  statusMap: Map<string, ArkUploadStatus>;
  setStatus: (assetId: string, status: ArkUploadStatus) => void;
  setStatuses: (entries: Array<{ assetId: string; status: ArkUploadStatus }>) => void;
  getStatus: (assetId: string) => ArkUploadStatus | undefined;
  clearStatus: (assetId: string) => void;
}

export const useArkAssetStore = create<ArkAssetState>((set, get) => ({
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
