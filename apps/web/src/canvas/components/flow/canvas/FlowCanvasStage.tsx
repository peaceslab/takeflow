"use client";

import type React from "react";
import { useCallback, useState } from "react";
import {
  Background,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
  type OnNodeDrag,
  type Connection,
  type OnEdgesChange,
  type NodeTypes,
  type EdgeTypes,
  type DefaultEdgeOptions,
  type NodeChange,
  type OnBeforeDelete,
  type OnSelectionChangeFunc,
  type NodeMouseHandler,
} from "@xyflow/react";
import { ContextMenu } from "@canvas/components/ui/context-menu";
import {
  ContextMenuContent,
  ContextMenuTrigger,
} from "@canvas/components/ui/context-menu";
import { FlowProvider } from "@canvas/contexts/FlowContext";
import { GroupRunConfirmDialog } from "@canvas/components/flow/GroupRunConfirmDialog";
import { useGroupRunController } from "@canvas/hooks/flow/useGroupRunController";
import { TitleTagHighlightProvider } from "@canvas/components/flow/canvas/titleTagHighlight";
import {
  readTitleTagColorId,
  TITLE_TAG_COLORS,
} from "@canvas/lib/flow/titleTagColor";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import { CanvasContextMenu, NodeContextMenu } from "@canvas/components/flow/CanvasContextMenu";
import { getNodeSubjectMedia } from "@canvas/lib/flow/nodeCapabilities";
import {
  dispatchImageNodeContextAction,
  isImageContextNode,
} from "@canvas/lib/flow/imageNodeContextAction";
import { FlowZoomVar } from "@canvas/components/flow/canvas/FlowZoomVar";
import type { NodeType } from "@canvas/lib/flow/constants";
import { FLOW_HANDLE_CONNECTION_RADIUS } from "@canvas/lib/flow/constants";
import { FlowConnectionInNodeSnap } from "@canvas/components/flow/canvas/FlowConnectionInNodeSnap";
import {
  ReferencePickBanner,
  ReferencePickLayer,
} from "@canvas/components/flow/canvas/ReferencePickOverlay";
import {
  ClipTimelinePickBanner,
  ClipTimelinePickLayer,
} from "@canvas/components/flow/ClipTimelinePickBanner";
import { FlowAlignmentGuides } from "@canvas/components/flow/canvas/FlowAlignmentGuides";
import type { FlowAlignmentGuidesState } from "@canvas/hooks/flow/useFlowNodeAlignmentSnap";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";
import { useReferencePickStore } from "@canvas/stores/referencePickStore";
import { FlowEdgesVisibleProvider } from "@canvas/components/flow/canvas/flowEdgesVisible";

const MINIMAP_NODE_FALLBACK = "rgba(255, 255, 255, 0.2)";
const MINIMAP_BG = [22, 24, 31] as const;

function softenTitleTagColor(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const mixed = channels.map((channel, index) =>
    Math.round(channel * 0.7 + MINIMAP_BG[index] * 0.3),
  );
  return `rgb(${mixed[0]}, ${mixed[1]}, ${mixed[2]})`;
}

function minimapNodeColor(node: Node): string {
  const id = readTitleTagColorId(node.data?.titleTagColor);
  if (!id) return MINIMAP_NODE_FALLBACK;
  const hex = TITLE_TAG_COLORS.find((item) => item.id === id)?.color;
  return hex ? softenTitleTagColor(hex) : MINIMAP_NODE_FALLBACK;
}

export type FlowCanvasStageProps = {
  initialViewport?: { x: number; y: number; zoom: number };
  reactFlowWrapperRef: React.RefObject<HTMLDivElement | null>;

  nodes: Node[];
  edges: Edge[];
  nodeTypes: NodeTypes;
  edgeTypes: EdgeTypes;
  defaultEdgeOptions: DefaultEdgeOptions;

  onNodesChange: (changes: NodeChange<Node>[]) => void;
  onEdgesChange: OnEdgesChange<Edge>;
  onConnect: (connection: Connection) => void;
  onConnectStart: (
    event: MouseEvent | TouchEvent,
    params: { nodeId: string | null; handleType: "source" | "target" | null },
  ) => void;
  onConnectEnd: (event: MouseEvent | TouchEvent) => void;
  onBeforeDelete?: OnBeforeDelete<Node, Edge>;
  onReconnect?: (oldEdge: Edge, newConnection: Connection) => void;
  onNodesDelete: (nodes: Node[]) => void;
  onEdgesDelete: () => void;
  onNodeDragStart?: OnNodeDrag<Node>;
  onNodeDrag?: OnNodeDrag<Node>;
  onNodeDragStop?: OnNodeDrag<Node>;
  alignmentGuides?: FlowAlignmentGuidesState;

  deleteKeyCode: string[] | null;
  onlyRenderVisibleElements: boolean;

  isMiniMapOpen: boolean;
  isSnapToGrid: boolean;
  showEdges: boolean;
  quickAddPreviewPath: string | null;

  projectId: string;
  canvasName?: string;
  folderName?: string | null;
  workflowSnippetScope?: CanvasRequestScope;
  updateNode: (
    nodeId: string,
    data: Partial<Node["data"]> & { width?: number; height?: number },
    options?: { skipHistory?: boolean; priorNodes?: Node[] },
  ) => void;
  activeTitleTagId: string | null;
  showHandleMenu?: (
    position: { x: number; y: number },
    options: NodeType[],
    nodeId: string,
    handleType: "source" | "target",
    onSelect: (nodeType: NodeType) => void,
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
  onLayoutGroupNodes?: (groupId: string, layout: import("@canvas/lib/flow/grouping").GroupLayoutType) => void;
  dispatchCommand?: (command: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;

  onAddNode: () => void;
  onUploadNode: () => void;
  onOpenPromptLibrary: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onCopyNodes: (nodeIds: string[]) => void;
  onDuplicateNodes: (nodeIds: string[]) => void;
  onDeleteNodes: (nodeIds: string[]) => void;
  onSaveNodeToSubjects: (nodeId: string) => void;

  onPaneClick?: (event: React.MouseEvent) => void;
  handlePaneContextMenu: (event: React.MouseEvent) => void;
  handlePaneDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  handlePaneDragOver: (event: React.DragEvent) => void;
  handlePaneDrop: (event: React.DragEvent) => void;

  /** 多选节点拖拽时的贝塞尔预览路径（用虚线区别于单节点连线实线） */
  multiSelectPreviewPaths?: string[] | null;
  canEdit?: boolean;
  /** Authoritative canvas selection events for Agent Composer (S1). */
  onSelectionChange?: OnSelectionChangeFunc<Node, Edge>;
  onNodeClick?: NodeMouseHandler<Node>;
  onSelectionStart?: (event: React.MouseEvent) => void;
  clipTimelinePicking?: boolean;
  clipTimelinePickNodeId?: string | null;
  startClipTimelinePick?: (timelineNodeId: string) => void;
  onClipTimelinePickExit?: () => void;
};

export function FlowCanvasStage({
  initialViewport,
  reactFlowWrapperRef,
  nodes,
  edges,
  nodeTypes,
  edgeTypes,
  defaultEdgeOptions,

  onNodesChange,
  onEdgesChange,
  onConnect,
  onConnectStart,
  onConnectEnd,
  onBeforeDelete,
  onReconnect,
  onNodesDelete,
  onEdgesDelete,
  onNodeDragStart,
  onNodeDrag,
  onNodeDragStop,
  alignmentGuides,

  deleteKeyCode,
  onlyRenderVisibleElements,

  isMiniMapOpen,
  isSnapToGrid,
  showEdges,
  quickAddPreviewPath,

  projectId,
  canvasName = "",
  folderName = null,
  workflowSnippetScope,
  updateNode,
  activeTitleTagId,
  showHandleMenu,
  onAddNodeAfter,
  onAddNodeBefore,
  onAddMultipleNodesAdjacent,
  onUngroupNode,
  onLayoutGroupNodes,
  dispatchCommand,
  submitOperation,
  flushCommands,
  dropPendingForCreatedNodes,

  onAddNode,
  onUploadNode,
  onOpenPromptLibrary,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onCopyNodes,
  onDuplicateNodes,
  onDeleteNodes,
  onSaveNodeToSubjects,

  handlePaneContextMenu,
  handlePaneDoubleClick,
  handlePaneDragOver,
  handlePaneDrop,
  multiSelectPreviewPaths,
  canEdit = true,
  onSelectionChange,
  onPaneClick,
  onNodeClick,
  onSelectionStart,
  clipTimelinePicking = false,
  clipTimelinePickNodeId = null,
  startClipTimelinePick,
  onClipTimelinePickExit,
}: FlowCanvasStageProps) {
  // 避免把常量散落在 page/shell：统一写在 stage
  const expandInteractionLocked = useFlowExpandInteractionStore((s) => s.locked);
  const expandModeActive = useFlowExpandInteractionStore(
    (s) => s.expandNodeId !== null,
  );
  const expandBlocksSelection = useFlowExpandInteractionStore(
    (s) =>
      s.submittingNodeId !== null ||
      (s.expandNodeId !== null && s.blockSelection),
  );
  const referencePicking = useReferencePickStore((state) => state.anchorNodeId !== null);
  const groupRunController = useGroupRunController({
    nodes,
    edges,
    isReadOnly: !canEdit,
  });
  const readonlyNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => {
      const selectionChanges = changes.filter(
        (change) => change.type === "select",
      );
      if (selectionChanges.length > 0) onNodesChange(selectionChanges);
    },
    [onNodesChange],
  );

  const [contextNodeId, setContextNodeId] = useState<string | null>(null);

  const resolveContextNodeIds = useCallback(
    (nodeId: string) => {
      const target = nodes.find((node) => node.id === nodeId);
      if (target?.selected) {
        return nodes.filter((node) => node.selected).map((node) => node.id);
      }
      return [nodeId];
    },
    [nodes],
  );

  const handleWrapperContextMenu = useCallback(
    (event: React.MouseEvent) => {
      handlePaneContextMenu(event);
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".react-flow__node")) {
        setContextNodeId(null);
      }
    },
    [handlePaneContextMenu],
  );

  const handleNodeContextMenu = useCallback<NodeMouseHandler<Node>>(
    (_event, node) => {
      setContextNodeId(node.id);
      if (!node.selected) {
        onNodesChange(
          nodes.map((item) => ({
            id: item.id,
            type: "select" as const,
            selected: item.id === node.id,
          })),
        );
      }
    },
    [nodes, onNodesChange],
  );

  const menuNodeId = contextNodeId;
  const menuNode = menuNodeId ? nodes.find((node) => node.id === menuNodeId) : undefined;
  const canSaveToSubjects = !!menuNode && !!getNodeSubjectMedia(menuNode);
  const showImageActions = isImageContextNode(menuNode);

  return (
    <div className="h-full w-full">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={reactFlowWrapperRef}
            className="relative h-full w-full"
            onContextMenu={canEdit ? handleWrapperContextMenu : undefined}
            onDoubleClick={canEdit ? handlePaneDoubleClick : undefined}
            onDragOver={canEdit ? handlePaneDragOver : undefined}
            onDrop={canEdit ? handlePaneDrop : undefined}
          >
            <FlowProvider
              updateNode={canEdit ? updateNode : () => {}}
              projectId={projectId}
              canvasName={canvasName}
              folderName={folderName}
              isReadOnly={!canEdit}
              workflowSnippetScope={workflowSnippetScope}
              showHandleMenu={canEdit ? showHandleMenu : undefined}
              onAddNodeAfter={canEdit ? onAddNodeAfter : undefined}
              onAddNodeBefore={canEdit ? onAddNodeBefore : undefined}
              onAddMultipleNodesAdjacent={canEdit ? onAddMultipleNodesAdjacent : undefined}
              onUngroupNode={canEdit ? onUngroupNode : undefined}
              onLayoutGroupNodes={canEdit ? onLayoutGroupNodes : undefined}
              groupRuns={groupRunController.groupRuns}
              onRequestGroupRun={canEdit ? groupRunController.requestGroupRun : undefined}
              onCancelGroupRun={canEdit ? groupRunController.cancelGroupRun : undefined}
              dispatchCommand={canEdit ? dispatchCommand : undefined}
              submitOperation={canEdit ? submitOperation : undefined}
              flushCommands={canEdit ? flushCommands : undefined}
              dropPendingForCreatedNodes={canEdit ? dropPendingForCreatedNodes : undefined}
              startClipTimelinePick={canEdit ? startClipTimelinePick : undefined}
            >
              <TitleTagHighlightProvider activeId={activeTitleTagId}>
              <FlowEdgesVisibleProvider visible={showEdges}>
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={canEdit ? onNodesChange : readonlyNodesChange}
                onEdgesChange={canEdit ? onEdgesChange : undefined}
                onSelectionChange={onSelectionChange}
                onConnect={canEdit ? onConnect : undefined}
                onConnectStart={canEdit ? onConnectStart : undefined}
                onConnectEnd={canEdit ? onConnectEnd : undefined}
                connectionRadius={FLOW_HANDLE_CONNECTION_RADIUS}
                onBeforeDelete={canEdit ? onBeforeDelete : undefined}
                onReconnect={canEdit ? onReconnect : undefined}
                onNodesDelete={canEdit ? onNodesDelete : undefined}
                onEdgesDelete={canEdit ? onEdgesDelete : undefined}
                onNodeDragStart={canEdit ? onNodeDragStart : undefined}
                onNodeDrag={canEdit ? onNodeDrag : undefined}
                onNodeDragStop={canEdit ? onNodeDragStop : undefined}
                onPaneClick={canEdit ? onPaneClick : undefined}
                onNodeClick={canEdit ? onNodeClick : undefined}
                onNodeContextMenu={canEdit ? handleNodeContextMenu : undefined}
                onSelectionStart={canEdit ? onSelectionStart : undefined}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                defaultEdgeOptions={defaultEdgeOptions}
                defaultViewport={initialViewport}
                minZoom={0.1}
                maxZoom={2}
                className={`${canEdit ? "h-full w-full" : "flow-readonly h-full w-full"}${showEdges ? "" : " flow-edges-collapsed"}`}
                panOnDrag={expandInteractionLocked ? false : [1]}
                panActivationKeyCode={expandInteractionLocked ? null : "Space"}
                panOnScroll={!expandInteractionLocked}
                zoomOnScroll={false}
                zoomOnDoubleClick={false}
                zoomOnPinch={
                  !(expandBlocksSelection || expandInteractionLocked)
                }
                zoomActivationKeyCode={
                  expandBlocksSelection || expandInteractionLocked
                    ? null
                    : ["Control", "Meta"]
                }
                selectionOnDrag={
                  !expandInteractionLocked &&
                  !expandBlocksSelection &&
                  !referencePicking &&
                  !clipTimelinePicking
                }
                elementsSelectable={!expandBlocksSelection}
                nodesFocusable={!expandBlocksSelection}
                edgesFocusable={canEdit && !expandBlocksSelection}
                selectionKeyCode={null}
                multiSelectionKeyCode={["Meta", "Control"]}
                deleteKeyCode={
                  canEdit &&
                  !expandBlocksSelection &&
                  !referencePicking &&
                  !clipTimelinePicking
                    ? deleteKeyCode
                    : null
                }
                nodesDraggable={
                  canEdit &&
                  !expandInteractionLocked &&
                  !referencePicking &&
                  !clipTimelinePicking
                }
                nodesConnectable={
                  canEdit &&
                  !expandInteractionLocked &&
                  !referencePicking &&
                  !clipTimelinePicking
                }
                edgesReconnectable={
                  canEdit &&
                  !expandInteractionLocked &&
                  !referencePicking &&
                  !clipTimelinePicking
                }
                noWheelClassName="prevent-zoom"
                onlyRenderVisibleElements={
                  onlyRenderVisibleElements &&
                  !expandModeActive &&
                  !groupRunController.suspendVirtualization
                }
                proOptions={{ hideAttribution: true }}
                snapToGrid={isSnapToGrid}
                snapGrid={[15, 15]}
              >
                <FlowZoomVar />
                {canEdit ? <ReferencePickLayer /> : null}
                {canEdit && clipTimelinePicking ? (
                  <ClipTimelinePickLayer timelineNodeId={clipTimelinePickNodeId} />
                ) : null}
                {canEdit ? <FlowConnectionInNodeSnap enabled /> : null}
                {canEdit && alignmentGuides ? (
                  <FlowAlignmentGuides guides={alignmentGuides} />
                ) : null}
                <Background gap={30} color="rgba(255, 255, 255, 0.05)" />
                {isMiniMapOpen && (
                  <MiniMap
                    position="bottom-left"
                    pannable={!expandInteractionLocked}
                    zoomable={!expandInteractionLocked}
                    nodeColor={minimapNodeColor}
                    maskStrokeColor="rgba(255, 255, 255, 0.2)"
                    maskStrokeWidth={1}
                    maskColor="rgba(43, 43, 43, 0.5)"
                    className="left-2! bottom-14! rounded-xl! border! border-white/10! bg-[#16181f]! shadow-xl! backdrop-blur-sm! overflow-hidden"
                  />
                )}
              </ReactFlow>
              </FlowEdgesVisibleProvider>
              {canEdit ? <ReferencePickBanner /> : null}
              {canEdit && clipTimelinePicking && onClipTimelinePickExit ? (
                <ClipTimelinePickBanner onExit={onClipTimelinePickExit} />
              ) : null}
              </TitleTagHighlightProvider>
            </FlowProvider>

            {quickAddPreviewPath && (
              <svg className="pointer-events-none absolute inset-0 z-5 overflow-visible">
                <path
                  d={quickAddPreviewPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.65)"
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              </svg>
            )}
            {multiSelectPreviewPaths && multiSelectPreviewPaths.length > 0 && (
              <svg className="pointer-events-none absolute inset-0 z-5 overflow-visible">
                {multiSelectPreviewPaths.map((d, i) => (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    stroke="rgba(255,255,255,0.65)"
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                ))}
              </svg>
            )}
          </div>
        </ContextMenuTrigger>

        {canEdit ? (
          <ContextMenuContent className="w-auto rounded-2xl border-white/10 bg-[#1c1c1c] p-0 shadow-[0_16px_40px_rgba(0,0,0,0.5)] transition-all duration-200 data-[state=closed]:opacity-0 data-[state=closed]:scale-95 data-[state=open]:opacity-100 data-[state=open]:scale-100">
            {menuNodeId ? (
              <NodeContextMenu
                onCopy={() => onCopyNodes(resolveContextNodeIds(menuNodeId))}
                onDuplicate={() => onDuplicateNodes(resolveContextNodeIds(menuNodeId))}
                onSaveToSubjects={() => onSaveNodeToSubjects(menuNodeId)}
                canSaveToSubjects={canSaveToSubjects}
                showImageActions={showImageActions}
                onSetCover={() => dispatchImageNodeContextAction(menuNodeId, "setCover")}
                onUndo={onUndo}
                canUndo={canUndo}
                onDelete={() => onDeleteNodes(resolveContextNodeIds(menuNodeId))}
              />
            ) : (
              <CanvasContextMenu
                onAddNode={onAddNode}
                onUploadNode={onUploadNode}
                onOpenPromptLibrary={onOpenPromptLibrary}
                onUndo={onUndo}
                onRedo={onRedo}
                canUndo={canUndo}
                canRedo={canRedo}
              />
            )}
          </ContextMenuContent>
        ) : null}
      </ContextMenu>
      <GroupRunConfirmDialog
        open={groupRunController.confirm !== null}
        countLine={groupRunController.confirm?.countLine ?? ""}
        onCancel={groupRunController.cancelConfirm}
        onStart={groupRunController.startGroupRun}
      />
    </div>
  );
}
