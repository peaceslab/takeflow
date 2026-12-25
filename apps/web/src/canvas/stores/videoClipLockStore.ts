import { create } from "zustand";

/**
 * 视频剪辑的跨组件实例锁：
 * 源节点因虚拟化卸载/重挂时，本地 useState 锁会丢失；用全局 store 按 sourceId + resultId 防重复提交。
 * 必须先有结果节点再 begin，没有 resultId 时不要调用 begin。
 */
interface VideoClipLockStore {
  clippingBySourceId: Record<string, string>;
  clippingByResultId: Record<string, string>;
  begin: (sourceId: string, resultId: string) => boolean;
  end: (sourceId: string, resultId: string) => void;
  isClipping: (sourceId: string) => boolean;
  isClippingResult: (resultId: string) => boolean;
}

export const useVideoClipLockStore = create<VideoClipLockStore>((set, get) => ({
  clippingBySourceId: {},
  clippingByResultId: {},

  begin: (sourceId, resultId) => {
    if (!sourceId || !resultId) return false;
    const { clippingBySourceId, clippingByResultId } = get();
    if (clippingBySourceId[sourceId] || clippingByResultId[resultId]) return false;
    set({
      clippingBySourceId: { ...clippingBySourceId, [sourceId]: resultId },
      clippingByResultId: { ...clippingByResultId, [resultId]: sourceId },
    });
    return true;
  },

  end: (sourceId, resultId) => {
    const { clippingBySourceId, clippingByResultId } = get();
    if (clippingBySourceId[sourceId] !== resultId) return;
    if (clippingByResultId[resultId] !== sourceId) return;
    const nextSource = { ...clippingBySourceId };
    const nextResult = { ...clippingByResultId };
    delete nextSource[sourceId];
    delete nextResult[resultId];
    set({
      clippingBySourceId: nextSource,
      clippingByResultId: nextResult,
    });
  },

  isClipping: (sourceId) => Boolean(get().clippingBySourceId[sourceId]),
  isClippingResult: (resultId) => Boolean(get().clippingByResultId[resultId]),
}));
