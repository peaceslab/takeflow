import { create } from "zustand";

interface ReferencePickStore {
  /** 正在从画布挑选前置节点的当前节点。 */
  anchorNodeId: string | null;
  toggle: (nodeId: string) => void;
  exit: () => void;
}

export const useReferencePickStore = create<ReferencePickStore>((set, get) => ({
  anchorNodeId: null,
  toggle: (nodeId) => {
    set({ anchorNodeId: get().anchorNodeId === nodeId ? null : nodeId });
  },
  exit: () => set({ anchorNodeId: null }),
}));
