"use client";
import { ReactFlow, type ReactFlowProps } from "@xyflow/react";
import type { ReactNode } from "react";
type Props = ReactFlowProps & {
  initialViewport?: ReactFlowProps["defaultViewport"];
  handleNodeContextMenu?: ReactFlowProps["onNodeContextMenu"];
  isSnapToGrid?: boolean;
  canEdit: boolean;
  showEdges?: boolean;
  expandInteractionLocked?: boolean;
  expandBlocksSelection?: boolean;
  referencePicking?: boolean;
  clipTimelinePicking?: boolean;
  expandModeActive?: boolean;
  suspendVirtualization?: boolean;
  embedded?: boolean;
};
export function CanvasStage({
  children,
  embedded,
  connectionRadius,
  suspendVirtualization,
  onMoveEnd,
  onInit,
  id,
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onSelectionChange,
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
  onPaneClick,
  onNodeClick,
  onSelectionStart,
  nodeTypes,
  edgeTypes,
  defaultEdgeOptions,
  deleteKeyCode,
  onlyRenderVisibleElements,
  initialViewport,
  isSnapToGrid,
  handleNodeContextMenu,
  canEdit,
  showEdges = true,
  expandInteractionLocked,
  expandBlocksSelection,
  referencePicking,
  clipTimelinePicking,
  expandModeActive,
}: Props) {
  return (
    <ReactFlow
      id={id}
      onMoveEnd={onMoveEnd}
      onInit={onInit}
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={canEdit ? onEdgesChange : undefined}
      onSelectionChange={onSelectionChange}
      onConnect={canEdit ? onConnect : undefined}
      onConnectStart={canEdit ? onConnectStart : undefined}
      onConnectEnd={canEdit ? onConnectEnd : undefined}
      connectionRadius={connectionRadius}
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
      panOnDrag={expandInteractionLocked ? false : embedded ? [0, 1] : [1]}
      panActivationKeyCode={
        embedded || expandInteractionLocked ? null : "Space"
      }
      panOnScroll={!expandInteractionLocked}
      zoomOnScroll={false}
      zoomOnDoubleClick={false}
      zoomOnPinch={!(expandBlocksSelection || expandInteractionLocked)}
      zoomActivationKeyCode={
        expandBlocksSelection || expandInteractionLocked
          ? null
          : ["Control", "Meta"]
      }
      selectionOnDrag={
        !embedded &&
        !expandInteractionLocked &&
        !expandBlocksSelection &&
        !referencePicking &&
        !clipTimelinePicking
      }
      elementsSelectable={!expandBlocksSelection}
      nodesFocusable={!expandBlocksSelection}
      edgesFocusable={canEdit && !expandBlocksSelection}
      selectionKeyCode={null}
      multiSelectionKeyCode={embedded ? null : ["Meta", "Control"]}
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
        onlyRenderVisibleElements && !expandModeActive && !suspendVirtualization
      }
      proOptions={{ hideAttribution: true }}
      snapToGrid={isSnapToGrid}
      snapGrid={[15, 15]}
    >
      {children}
    </ReactFlow>
  );
}
export function ProjectGrid<T>({
  rows,
  create,
  loading,
  render,
  className,
}: {
  rows: T[];
  create: ReactNode;
  loading?: ReactNode;
  render: (row: T) => ReactNode;
  className: string;
}) {
  return (
    <div className={className}>
      {create}
      {loading ?? rows.map(render)}
    </div>
  );
}
