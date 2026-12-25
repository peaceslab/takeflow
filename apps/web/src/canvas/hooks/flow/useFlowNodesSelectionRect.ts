"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { useStore, useStoreApi, type Node } from "@xyflow/react";
import {
  countEffectiveSelectedNodes,
  resolveNodesSelectionRectWrite,
} from "@canvas/lib/flow/nodes-selection-rect";

interface UseFlowNodesSelectionRectOptions {
  nodes: Node[];
  isDataReady: boolean;
}

/**
 * 程序化多选（粘贴、插入模板等）后补开透明框选框，与多选工具栏对齐。
 * 打开 wrap rect 放到 rAF，并用 React 已 flush 的选中数回读：点空白取消时
 * store.nodes / nodeLookup.selected 还是旧值，立刻写回 true 会把透明层抢回来。
 */
export function useFlowNodesSelectionRect({
  nodes,
  isDataReady,
}: UseFlowNodesSelectionRectOptions) {
  const store = useStoreApi();
  const userSelectionActive = useStore((s) => s.userSelectionActive);
  const nodesSelectionActive = useStore((s) => s.nodesSelectionActive);
  const effectiveSelectedCount = useMemo(
    () => countEffectiveSelectedNodes(nodes),
    [nodes],
  );
  const pendingActivateRef = useRef<number | null>(null);
  const latestCountRef = useRef(effectiveSelectedCount);

  useLayoutEffect(() => {
    latestCountRef.current = effectiveSelectedCount;
    if (!isDataReady) return;

    const write = resolveNodesSelectionRectWrite({
      effectiveSelectedCount,
      userSelectionActive,
      nodesSelectionActive,
    });

    if (pendingActivateRef.current != null) {
      cancelAnimationFrame(pendingActivateRef.current);
      pendingActivateRef.current = null;
    }

    if (write.apply === "skip") return;

    if (write.apply === "now") {
      store.setState({ nodesSelectionActive: write.nextActive });
      return;
    }

    pendingActivateRef.current = requestAnimationFrame(() => {
      pendingActivateRef.current = null;
      const latestWrite = resolveNodesSelectionRectWrite({
        effectiveSelectedCount: latestCountRef.current,
        userSelectionActive: store.getState().userSelectionActive,
        nodesSelectionActive: store.getState().nodesSelectionActive,
      });
      if (latestWrite.apply === "skip") return;
      store.setState({ nodesSelectionActive: latestWrite.nextActive });
    });

    return () => {
      if (pendingActivateRef.current != null) {
        cancelAnimationFrame(pendingActivateRef.current);
        pendingActivateRef.current = null;
      }
    };
  }, [
    isDataReady,
    nodesSelectionActive,
    effectiveSelectedCount,
    store,
    userSelectionActive,
  ]);
}
