import { create } from "zustand";

import type { VideoReferenceCaps } from "@canvas/lib/flow/referencePick";

interface VideoReferenceCapsStore {
  /** 视频节点操作区当前模式对应的参考能力，优先于节点里已落库的模式。 */
  byNodeId: Record<string, VideoReferenceCaps>;
  publish: (nodeId: string, caps: VideoReferenceCaps) => void;
}

export const useVideoReferenceCapsStore = create<VideoReferenceCapsStore>((set) => ({
  byNodeId: {},
  publish: (nodeId, caps) => {
    set((state) => {
      const previous = state.byNodeId[nodeId];
      if (previous?.video === caps.video && previous.audio === caps.audio) return state;
      return { byNodeId: { ...state.byNodeId, [nodeId]: caps } };
    });
  },
}));
