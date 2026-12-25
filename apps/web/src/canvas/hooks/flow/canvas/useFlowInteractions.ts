"use client";

import type { RefObject } from "react";
import type { Edge, Node } from "@xyflow/react";
import { useFlowCopyPaste } from "@canvas/hooks/flow/useFlowCopyPaste";
import { useFlowUndoRedo } from "@canvas/hooks/flow/useFlowUndoRedo";
import { useFlowEdgeSelection } from "@canvas/hooks/flow/useFlowEdgeSelection";
import { useFlowNodesSelectionRect } from "@canvas/hooks/flow/useFlowNodesSelectionRect";
import type { Viewport } from "@xyflow/react";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";

export type FlowInteractionsParams = {
  wrapperRef: RefObject<HTMLElement | null>;
  projectId: string;

  nodes: Node[];
  edges: Edge[];
  setNodes: (updater: Node[] | ((nodes: Node[]) => Node[])) => void;
  setEdges: (updater: Edge[] | ((edges: Edge[]) => Edge[])) => void;

  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number };
  getViewport: () => Viewport;
  addNode: (
    nodeType: NodeType,
    position: { x: number; y: number },
    options?: { id?: string; data?: Record<string, unknown>; width?: number; height?: number },
  ) => void;
  dispatchCommand?: (action: CanvasAction) => void;
  undo: () => void | Promise<boolean | void>;
  redo: () => void | Promise<boolean | void>;
  canUndo: boolean;
  canRedo: boolean;

  isDataReady: boolean;
  canEdit: boolean;
};

/**
 * Phase 4：交互能力收口
 * - copy/paste（含从系统文件夹粘贴媒体文件为上传节点）
 * - undo/redo
 * - edge selection (节点选中联动边选中)
 * - 多选工具栏与透明框选框对齐
 *
 * 粘贴等多选后补开 nodesSelectionActive，使透明框选框与多选工具栏同时出现。
 */
export function useFlowInteractions({
  wrapperRef,
  projectId,
  nodes,
  edges,
  setNodes,
  setEdges,
  screenToFlowPosition,
  getViewport,
  addNode,
  dispatchCommand,
  undo,
  redo,
  canUndo,
  canRedo,
  isDataReady,
  canEdit,
}: FlowInteractionsParams) {
  // copy / paste
  const { copyNodes, pasteClipboard, duplicateNodes } = useFlowCopyPaste({
    wrapperRef,
    sourceProjectId: projectId,
    nodes,
    edges,
    setNodes,
    setEdges,
    addNode,
    dispatchCommand,
    screenToFlowPosition,
    getViewport,
    enabled: isDataReady && canEdit,
  });

  // undo / redo（快捷键监听；历史由命令控制器消费 inverse）
  useFlowUndoRedo({
    undo,
    redo,
    canUndo,
    canRedo,
    enabled: isDataReady && canEdit,
  });

  // 节点选中时自动选中连边
  useFlowEdgeSelection({
    nodes,
    isDataReady,
  });

  // 多选时补开透明框选框，与顶部多选工具栏对齐
  useFlowNodesSelectionRect({
    nodes,
    isDataReady,
  });

  return { undo, redo, canUndo, canRedo, copyNodes, pasteClipboard, duplicateNodes };
}
