/**
 * Seedance 2.0 补贴版合规验证状态 Store（独立于满血版 ark store）
 */

import { create } from "zustand";

export type DawnloadUploadStatus =
  | "uploading"
  | "processing"
  | "approved"
  | "failed";

export interface DawnloadAssetEntry {
  status: DawnloadUploadStatus;
  dawnloadAssetUri: string | null;
}

interface DawnloadAssetState {
  byAssetId: Record<string, DawnloadAssetEntry>;
  setStatus: (
    assetId: string,
    entry: { status: DawnloadUploadStatus; dawnloadAssetUri: string | null },
  ) => void;
  setStatuses: (
    entries: Array<{
      assetId: string;
      status: DawnloadUploadStatus;
      dawnloadAssetUri: string | null;
    }>,
  ) => void;
  getStatus: (assetId: string) => DawnloadAssetEntry | undefined;
  clearStatus: (assetId: string) => void;
}

export const useDawnloadAssetStore = create<DawnloadAssetState>((set, get) => ({
  byAssetId: {},

  setStatus: (assetId, entry) =>
    set((state) => ({
      byAssetId: {
        ...state.byAssetId,
        [assetId]: entry,
      },
    })),

  setStatuses: (entries) =>
    set((state) => {
      const next = { ...state.byAssetId };
      for (const { assetId, status, dawnloadAssetUri } of entries) {
        next[assetId] = { status, dawnloadAssetUri };
      }
      return { byAssetId: next };
    }),

  getStatus: (assetId) => get().byAssetId[assetId],

  clearStatus: (assetId) =>
    set((state) => {
      const next = { ...state.byAssetId };
      delete next[assetId];
      return { byAssetId: next };
    }),
}));
