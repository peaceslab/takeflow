"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Node } from "@xyflow/react";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { GroupLayoutType } from "@canvas/lib/flow/grouping";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import type { GroupRunView } from "@canvas/hooks/flow/useGroupRunController";

type FlowUpdateNodeOptions = {
  skipHistory?: boolean;
  /** 写回前的节点快照。先 setNodes 再取当前节点当 prior，撤销会原地不动。 */
  priorNodes?: Node[];
};

interface FlowContextValue {
  updateNode: (
    nodeId: string,
    data: Partial<Node["data"]> & { width?: number; height?: number },
    options?: FlowUpdateNodeOptions,
  ) => void;
  projectId: string;
  /** 下载文件名用的画布名；不在文件夹内时与节点名拼接 */
  canvasName: string;
  /** 下载文件名用的文件夹名；画布不在文件夹内时为 null */
  folderName: string | null;
  isReadOnly: boolean;
  /** 工作流模板 API：团队画布带 teamIdHeaderOverride，个人画布 omitTeamContext */
  workflowSnippetScope?: CanvasRequestScope;
  showHandleMenu?: (
    position: { x: number; y: number },
    options: NodeType[],
    nodeId: string,
    handleType: "source" | "target",
    onSelect: (nodeType: NodeType) => void
  ) => void;
  /** 在指定节点右侧添加新节点并连线（如文生视频） */
  onAddNodeAfter?: (nodeId: string, nodeType: NodeType) => void;
  /** 在指定节点左侧添加新节点并连线（如图片反推提示词） */
  onAddNodeBefore?: (nodeId: string, nodeType: NodeType) => void;
  /** 添加多个相邻节点并连线（通用方法，支持自定义数量、方向、位置、连线方向） */
  onAddMultipleNodesAdjacent?: (
    nodeId: string,
    nodeType: NodeType,
    options?: {
      count?: number;
      direction?: "vertical" | "horizontal";
      position?: "before" | "after";
      edgeDirection?: "source" | "target";
      spacing?: number;
    },
  ) => void;
  onUngroupNode?: (groupId: string) => void;
  /** 对分组内子节点应用宫格/水平布局并自动调整分组大小 */
  onLayoutGroupNodes?: (groupId: string, layout: GroupLayoutType) => void;
  groupRuns?: GroupRunView[];
  onRequestGroupRun?: (groupId: string) => void;
  onCancelGroupRun?: (groupId: string) => void;
  dispatchCommand?: (command: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  startClipTimelinePick?: (timelineNodeId: string) => void;
}

const FlowContext = createContext<FlowContextValue | null>(null);

export function FlowProvider({
  children,
  updateNode,
  projectId,
  canvasName = "",
  folderName = null,
  workflowSnippetScope,
  showHandleMenu,
  onAddNodeAfter,
  onAddNodeBefore,
  onAddMultipleNodesAdjacent,
  onUngroupNode,
  onLayoutGroupNodes,
  groupRuns = [],
  onRequestGroupRun,
  onCancelGroupRun,
  dispatchCommand,
  submitOperation,
  flushCommands,
  dropPendingForCreatedNodes,
  isReadOnly = false,
  startClipTimelinePick,
}: {
  children: ReactNode;
  updateNode: (
    nodeId: string,
    data: Partial<Node["data"]> & { width?: number; height?: number },
    options?: FlowUpdateNodeOptions,
  ) => void;
  projectId: string;
  canvasName?: string;
  folderName?: string | null;
  isReadOnly?: boolean;
  workflowSnippetScope?: CanvasRequestScope;
  showHandleMenu?: (
    position: { x: number; y: number },
    options: NodeType[],
    nodeId: string,
    handleType: "source" | "target",
    onSelect: (nodeType: NodeType) => void
  ) => void;
  onAddNodeAfter?: (nodeId: string, nodeType: NodeType) => void;
  onAddNodeBefore?: (nodeId: string, nodeType: NodeType) => void;
  onAddMultipleNodesAdjacent?: (
    nodeId: string,
    nodeType: NodeType,
    options?: {
      count?: number;
      direction?: "vertical" | "horizontal";
      position?: "before" | "after";
      edgeDirection?: "source" | "target";
      spacing?: number;
    },
  ) => void;
  onUngroupNode?: (groupId: string) => void;
  onLayoutGroupNodes?: (groupId: string, layout: GroupLayoutType) => void;
  groupRuns?: GroupRunView[];
  onRequestGroupRun?: (groupId: string) => void;
  onCancelGroupRun?: (groupId: string) => void;
  dispatchCommand?: (command: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  startClipTimelinePick?: (timelineNodeId: string) => void;
}) {
  const value = useMemo(
    () => ({
      updateNode,
      projectId,
      canvasName,
      folderName,
      isReadOnly,
      workflowSnippetScope,
      showHandleMenu,
      onAddNodeAfter,
      onAddNodeBefore,
      onAddMultipleNodesAdjacent,
      onUngroupNode,
      onLayoutGroupNodes,
      groupRuns,
      onRequestGroupRun,
      onCancelGroupRun,
      dispatchCommand,
      submitOperation,
      flushCommands,
      dropPendingForCreatedNodes,
      startClipTimelinePick,
    }),
    [
      updateNode,
      projectId,
      canvasName,
      folderName,
      isReadOnly,
      workflowSnippetScope,
      showHandleMenu,
      onAddNodeAfter,
      onAddNodeBefore,
      onAddMultipleNodesAdjacent,
      onUngroupNode,
      onLayoutGroupNodes,
      groupRuns,
      onRequestGroupRun,
      onCancelGroupRun,
      dispatchCommand,
      submitOperation,
      flushCommands,
      dropPendingForCreatedNodes,
      startClipTimelinePick,
    ],
  );

  return <FlowContext.Provider value={value}>{children}</FlowContext.Provider>;
}

export function useFlowContext() {
  const context = useContext(FlowContext);
  if (!context) {
    throw new Error("useFlowContext must be used within FlowProvider");
  }
  return context;
}
