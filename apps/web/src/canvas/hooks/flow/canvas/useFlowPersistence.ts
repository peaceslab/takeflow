"use client";

import { useEffect, useRef } from "react";
import type { Edge, Node, Viewport } from "@xyflow/react";
import { useFlowDataRestore } from "@canvas/hooks/useFlowDataRestore";
import { useFlowCanvasCommands } from "@canvas/hooks/flow/canvas/useFlowCanvasCommands";
import { isFlowDataReadyForProject } from "@canvas/lib/flow/flowHydrateGuards";
import type { FlowEdgeDb, FlowNodeDb, FlowProject } from "@canvas/lib/api/flow";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";

export type FlowPersistenceParams = {
  projectId: string;
  canEdit: boolean;

  nodes: Node[];
  edges: Edge[];

  projectData:
    | {
        project: FlowProject & { viewport?: Viewport };
        nodes: FlowNodeDb[];
        edges: FlowEdgeDb[];
      }
    | undefined;
  isLoading: boolean;
  setNodes: (nodes: Node[]) => void;
  setEdges: (edges: Edge[]) => void;
  setViewport: (viewport: Viewport) => void;
  convertDbNodesToFlowNodes: (nodes: FlowNodeDb[]) => Node[];
  convertDbEdgesToFlowEdges: (edges: FlowEdgeDb[]) => Edge[];
  requestScope?: FlowProjectRequestScope;
};

export function useFlowPersistence({
  projectId,
  canEdit,
  nodes,
  edges,
  projectData,
  isLoading,
  setNodes,
  setEdges,
  setViewport,
  convertDbNodesToFlowNodes,
  convertDbEdgesToFlowEdges,
  requestScope,
}: FlowPersistenceParams) {
  const commands = useFlowCanvasCommands({
    projectId,
    nodes,
    edges,
    setNodes,
    setEdges,
    requestScope,
  });

  const { isRestoring, isDataReady } = useFlowDataRestore({
    projectId,
    projectData,
    isLoading,
    hydrateProject: commands.hydrateProject,
    setViewport,
    convertDbNodesToFlowNodes,
    convertDbEdgesToFlowEdges,
    queueIdle: !commands.saveError && !commands.hasPendingCommands,
  });

  /*
   * 命令入口额外要求「已加载的数据就属于当前 projectId」。
   *
   * 切换项目的那一次提交里，isDataReady 仍是上一个项目留下的 true（useFlowDataRestore
   * 要到下一个 requestAnimationFrame 才置 false），而 nodes 还是上一个项目的节点。
   * 只看 isDataReady 会在这一瞬间把旧项目画面当成新项目已就绪。
   *
   * projectData 在新查询开始时为 undefined（useFlowProject 设了 gcTime: 0 无缓存），
   * 因此这个条件能精确盖住那一帧，且不依赖任何状态转换的先后顺序。
   */
  const isDataReadyForProject = isFlowDataReadyForProject({
    isDataReady,
    loadedProjectId: projectData?.project?.id,
    projectId,
  });

  const enabled = canEdit && projectId !== "new" && isDataReadyForProject;
  commands.setEnabled(enabled);

  const unloadRef = useRef({
    enabled: false,
    hasPending: false,
    flush: async () => {},
  });
  /* eslint-disable react-hooks/refs -- latest-value unload handlers */
  unloadRef.current = {
    enabled,
    hasPending: commands.hasPendingCommands,
    flush: commands.flushCommands,
  };
  /* eslint-enable react-hooks/refs */

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = unloadRef.current;
      if (!current.enabled) return;
      current.flush().catch(() => {});
      if (current.hasPending) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const handlePageHide = () => {
      const current = unloadRef.current;
      if (!current.enabled) return;
      current.flush().catch(() => {});
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  return {
    isRestoring,
    isDataReady,
    isSaving: commands.isSaving,
    saveError: commands.saveError,
    dispatchCommand: commands.dispatchCommand,
    dispatchCommands: commands.dispatchCommands,
    submitOperation: commands.submitOperation,
    flushCommands: commands.flushCommands,
    retrySave: commands.retrySave,
    dropPendingForCreatedNodes: commands.dropPendingForCreatedNodes,
    hydrateProject: commands.hydrateProject,
    getHistory: commands.getHistory,
    undo: commands.undo,
    redo: commands.redo,
    canUndo: commands.canUndo(),
    canRedo: commands.canRedo(),
  };
}
