import { create } from "zustand";

/**
 * 音视频分离的跨组件实例锁：
 * 源节点因虚拟化卸载/重挂时，本地 useState 锁会丢失；用全局 store 防止重复触发。
 */
interface AvSeparateLockStore {
  separatingByNodeId: Record<string, true>;
  begin: (nodeId: string) => boolean;
  end: (nodeId: string) => void;
  isSeparating: (nodeId: string) => boolean;
}

export const useAvSeparateLockStore = create<AvSeparateLockStore>((set, get) => ({
  separatingByNodeId: {},

  begin: (nodeId) => {
    if (get().separatingByNodeId[nodeId]) return false;
    set((state) => ({
      separatingByNodeId: { ...state.separatingByNodeId, [nodeId]: true },
    }));
    return true;
  },

  end: (nodeId) => {
    if (!get().separatingByNodeId[nodeId]) return;
    set((state) => {
      const next = { ...state.separatingByNodeId };
      delete next[nodeId];
      return { separatingByNodeId: next };
    });
  },

  isSeparating: (nodeId) => Boolean(get().separatingByNodeId[nodeId]),
}));
