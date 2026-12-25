import { create } from "zustand";

interface AudioProcessLockStore {
  processingBySourceId: Record<string, string>;
  processingByResultId: Record<string, string>;
  begin: (sourceId: string, resultId: string) => boolean;
  end: (sourceId: string, resultId: string) => void;
  isProcessing: (sourceId: string) => boolean;
  isProcessingResult: (resultId: string) => boolean;
}

export const useAudioProcessLockStore = create<AudioProcessLockStore>(
  (set, get) => ({
    processingBySourceId: {},
    processingByResultId: {},

    begin: (sourceId, resultId) => {
      if (!sourceId || !resultId) return false;
      const { processingBySourceId, processingByResultId } = get();
      if (processingBySourceId[sourceId] || processingByResultId[resultId]) {
        return false;
      }
      set({
        processingBySourceId: { ...processingBySourceId, [sourceId]: resultId },
        processingByResultId: { ...processingByResultId, [resultId]: sourceId },
      });
      return true;
    },

    end: (sourceId, resultId) => {
      const { processingBySourceId, processingByResultId } = get();
      if (processingBySourceId[sourceId] !== resultId) return;
      if (processingByResultId[resultId] !== sourceId) return;
      const nextSource = { ...processingBySourceId };
      const nextResult = { ...processingByResultId };
      delete nextSource[sourceId];
      delete nextResult[resultId];
      set({
        processingBySourceId: nextSource,
        processingByResultId: nextResult,
      });
    },

    isProcessing: (sourceId) => Boolean(get().processingBySourceId[sourceId]),
    isProcessingResult: (resultId) =>
      Boolean(get().processingByResultId[resultId]),
  }),
);
