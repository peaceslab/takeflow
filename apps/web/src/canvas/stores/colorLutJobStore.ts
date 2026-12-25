import { create } from "zustand";

/**
 * 本地调色任务锁 + 进度：源节点虚拟化卸载 / 重挂时 useState 会丢，
 * 结果节点挂载时也要靠它区分「本会话进行中」与「刷新残留」。必须先有 resultId 再 begin。
 */
interface ColorLutJobStore {
  resultBySourceId: Record<string, string>;
  sourceByResultId: Record<string, string>;
  progressByResultId: Record<string, number>;
  begin: (sourceId: string, resultId: string) => boolean;
  end: (sourceId: string, resultId: string) => void;
  setProgress: (resultId: string, progress: number) => void;
  isRunning: (sourceId: string) => boolean;
  isRunningResult: (resultId: string) => boolean;
}

export const useColorLutJobStore = create<ColorLutJobStore>((set, get) => ({
  resultBySourceId: {},
  sourceByResultId: {},
  progressByResultId: {},

  begin: (sourceId, resultId) => {
    if (!sourceId || !resultId) return false;
    const { resultBySourceId, sourceByResultId } = get();
    if (resultBySourceId[sourceId] || sourceByResultId[resultId]) return false;
    set({
      resultBySourceId: { ...resultBySourceId, [sourceId]: resultId },
      sourceByResultId: { ...sourceByResultId, [resultId]: sourceId },
    });
    return true;
  },

  end: (sourceId, resultId) => {
    const { resultBySourceId, sourceByResultId, progressByResultId } = get();
    if (resultBySourceId[sourceId] !== resultId) return;
    if (sourceByResultId[resultId] !== sourceId) return;
    const nextBySource = { ...resultBySourceId };
    const nextByResult = { ...sourceByResultId };
    const nextProgress = { ...progressByResultId };
    delete nextBySource[sourceId];
    delete nextByResult[resultId];
    delete nextProgress[resultId];
    set({
      resultBySourceId: nextBySource,
      sourceByResultId: nextByResult,
      progressByResultId: nextProgress,
    });
  },

  setProgress: (resultId, progress) => {
    if (!get().sourceByResultId[resultId]) return;
    set({
      progressByResultId: {
        ...get().progressByResultId,
        [resultId]: Math.min(Math.max(progress, 0), 1),
      },
    });
  },

  isRunning: (sourceId) => Boolean(get().resultBySourceId[sourceId]),
  isRunningResult: (resultId) => Boolean(get().sourceByResultId[resultId]),
}));
