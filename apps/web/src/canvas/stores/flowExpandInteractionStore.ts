import { create } from "zustand";

/**
 * 扩图模式全局交互锁：
 * - expandNodeId：当前扩图节点（同时仅一个，进入时立即占用）
 * - locked：是否禁止画布平移（可在 setViewport 后再打开，避免打断居中动画）
 * - submittingNodeId：提交中禁止其他节点进入扩图 / 禁止改选中
 */
interface FlowExpandInteractionStore {
  expandNodeId: string | null;
  submittingNodeId: string | null;
  locked: boolean;
  /** 扩图需要禁止点空白改选；字幕擦除需要允许取消选中退出 */
  blockSelection: boolean;
  /**
   * 抢占扩图权。若其他节点正在提交则失败。
   * 成功后 expandNodeId 变为 nodeId（可挤掉未提交的另一节点）。
   */
  acquire: (nodeId: string, options?: { blockSelection?: boolean }) => boolean;
  /** 仅当持有者为 nodeId 时打开平移锁 */
  enablePanLock: (nodeId: string) => void;
  /** 仅当持有者为 nodeId 且未在提交时释放 */
  release: (nodeId: string) => void;
  beginSubmit: (nodeId: string) => boolean;
  endSubmit: (nodeId: string) => void;
}

export const useFlowExpandInteractionStore = create<FlowExpandInteractionStore>(
  (set, get) => ({
    expandNodeId: null,
    submittingNodeId: null,
    locked: false,
    blockSelection: false,

    acquire: (nodeId, options) => {
      const { submittingNodeId } = get();
      if (submittingNodeId && submittingNodeId !== nodeId) {
        return false;
      }
      set({
        expandNodeId: nodeId,
        // 新持有者默认先不锁平移，由 enablePanLock 延迟打开
        locked: false,
        blockSelection: options?.blockSelection ?? true,
        submittingNodeId: get().submittingNodeId,
      });
      return true;
    },

    enablePanLock: (nodeId) => {
      if (get().expandNodeId !== nodeId) return;
      set({ locked: true });
    },

    release: (nodeId) => {
      const { expandNodeId, submittingNodeId } = get();
      if (expandNodeId !== nodeId) return;
      // 退出扩图时一并清提交标记（成功提交后会先 reset 本地模式再 finally endSubmit）
      set({
        expandNodeId: null,
        submittingNodeId:
          submittingNodeId === nodeId ? null : submittingNodeId,
        locked: false,
        blockSelection: false,
      });
    },

    beginSubmit: (nodeId) => {
      const { expandNodeId } = get();
      if (expandNodeId !== nodeId) return false;
      set({
        expandNodeId,
        submittingNodeId: nodeId,
        locked: true,
      });
      return true;
    },

    endSubmit: (nodeId) => {
      const { expandNodeId, submittingNodeId } = get();
      if (submittingNodeId !== nodeId) return;
      set({
        expandNodeId,
        submittingNodeId: null,
        locked: expandNodeId !== null,
      });
    },
  }),
);
