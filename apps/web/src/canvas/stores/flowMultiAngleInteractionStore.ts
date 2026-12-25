import { create } from "zustand";
import {
  clampMultiAngle,
  MULTI_ANGLE_DEFAULTS,
  type MultiAngleState,
} from "@canvas/lib/flow/multiAngleParams";

/**
 * 多角度模式：同时只有一个节点打开面板。
 * 角度保存在这里，节点被虚拟化卸掉后重新挂载仍能恢复。
 * 不锁画布平移。卸载组件时不要 release。
 */
type FlowMultiAngleInteractionStore = {
  activeNodeId: string | null;
  state: MultiAngleState;
  submittingNodeId: string | null;
  /** 每次打开或关闭都加一，用来认出还在读图的旧提交。 */
  session: number;
  submitSession: number | null;
  acquire: (nodeId: string) => void;
  release: (nodeId: string) => void;
  setState: (state: MultiAngleState) => void;
  reset: () => void;
  beginSubmit: (nodeId: string) => boolean;
  endSubmit: (nodeId: string) => void;
  /** 这次提交仍属于当前打开的会话时为 true。 */
  isSubmitCurrent: (nodeId: string) => boolean;
};

export const useFlowMultiAngleInteractionStore =
  create<FlowMultiAngleInteractionStore>((set, get) => ({
    activeNodeId: null,
    state: MULTI_ANGLE_DEFAULTS,
    submittingNodeId: null,
    session: 0,
    submitSession: null,

    acquire: (nodeId) => {
      set((current) => ({
        activeNodeId: nodeId,
        state: MULTI_ANGLE_DEFAULTS,
        session: current.session + 1,
      }));
    },

    release: (nodeId) => {
      if (get().activeNodeId !== nodeId) return;
      set((current) => ({
        activeNodeId: null,
        state: MULTI_ANGLE_DEFAULTS,
        session: current.session + 1,
      }));
    },

    setState: (next) => {
      set({ state: clampMultiAngle(next) });
    },

    reset: () => {
      set({ state: MULTI_ANGLE_DEFAULTS });
    },

    beginSubmit: (nodeId) => {
      const current = get();
      if (current.submittingNodeId) return false;
      if (current.activeNodeId !== nodeId) return false;
      set({ submittingNodeId: nodeId, submitSession: current.session });
      return true;
    },

    endSubmit: (nodeId) => {
      if (get().submittingNodeId !== nodeId) return;
      set({ submittingNodeId: null, submitSession: null });
    },

    isSubmitCurrent: (nodeId) => {
      const current = get();
      return (
        current.submittingNodeId === nodeId &&
        current.activeNodeId === nodeId &&
        current.submitSession === current.session
      );
    },
  }));
