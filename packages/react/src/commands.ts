import type { Edge, Node } from "@xyflow/react";

export const PERSISTED_CANVAS_COMMAND_TYPES = [
  "create_node",
  "patch_node",
  "create_edge",
  "patch_edge",
  "delete_elements",
  "reconnect_edge",
  "ungroup",
  "regroup",
] as const;

export type PersistedCanvasCommandType =
  (typeof PERSISTED_CANVAS_COMMAND_TYPES)[number];

export const CANVAS_COMMAND_CAUSES = [
  "user",
  "tool",
  "grouping",
  "edge_reconnect",
  "tool_rollback",
  "undo",
  "redo",
] as const;

export type CanvasCommandCause = (typeof CANVAS_COMMAND_CAUSES)[number];

export const LOCAL_CANVAS_EVENT_TYPES = [
  "HYDRATE_PROJECT",
  "SELECT",
  "HOVER",
  "SET_CONNECTION_PATH",
  "APPLY_SERVER_SYNC",
] as const;

export type LocalCanvasEventType = (typeof LOCAL_CANVAS_EVENT_TYPES)[number];

export interface FlowPosition {
  x: number;
  y: number;
}

export interface FlowChildPatch {
  nodeId: string;
  parentId: string | null;
  position: FlowPosition;
}

export interface FlowCanvasNode {
  id: string;
  type: string;
  position: FlowPosition;
  data: Record<string, unknown>;
  width?: number;
  height?: number;
  parentId?: string | null;
}

export interface FlowCanvasEdge {
  id: string;
  source: string;
  target: string;
  animated?: boolean;
  data?: Record<string, unknown>;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface FlowNodePatch {
  position?: FlowPosition | null;
  data?: Record<string, unknown>;
  width?: number;
  height?: number;
  parentId?: string | null;
  type?: string;
}

export interface FlowEdgePatch {
  source?: string;
  target?: string;
  animated?: boolean;
  data?: Record<string, unknown>;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface FlowRegroupGroup {
  id: string;
  type: "groupNode";
  position: FlowPosition;
  data: Record<string, unknown>;
  width?: number;
  height?: number;
}

export interface CanvasCommandBase {
  commandId: string;
  projectId: string;
  cause: CanvasCommandCause;
}

export interface CreateNodeCommand extends CanvasCommandBase {
  type: "create_node";
  node: FlowCanvasNode;
}

export interface PatchNodeCommand extends CanvasCommandBase {
  type: "patch_node";
  nodeId: string;
  patch: FlowNodePatch;
}

export interface CreateEdgeCommand extends CanvasCommandBase {
  type: "create_edge";
  edge: FlowCanvasEdge;
}

export interface PatchEdgeCommand extends CanvasCommandBase {
  type: "patch_edge";
  edgeId: string;
  patch: FlowEdgePatch;
}

export interface DeleteElementsCommand extends CanvasCommandBase {
  type: "delete_elements";
  nodeIds: string[];
  edgeIds: string[];
  childPatches?: FlowChildPatch[];
}

export interface ReconnectEdgeCommand extends CanvasCommandBase {
  type: "reconnect_edge";
  edgeId: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface UngroupCommand extends CanvasCommandBase {
  type: "ungroup";
  groupId: string;
  childPatches: FlowChildPatch[];
}

export interface RegroupCommand extends CanvasCommandBase {
  type: "regroup";
  removeGroupIds: string[];
  group: FlowRegroupGroup;
  childPatches: FlowChildPatch[];
}

export type PersistedCanvasCommand =
  | CreateNodeCommand
  | PatchNodeCommand
  | CreateEdgeCommand
  | PatchEdgeCommand
  | DeleteElementsCommand
  | ReconnectEdgeCommand
  | UngroupCommand
  | RegroupCommand;

export interface HydrateProjectEvent {
  type: "HYDRATE_PROJECT";
  projectId: string;
  nodes: Node[];
  edges: Edge[];
}

export interface SelectEvent {
  type: "SELECT";
  nodeIds: string[];
  edgeIds: string[];
}

export interface HoverEvent {
  type: "HOVER";
  nodeId?: string | null;
  edgeId?: string | null;
}

export interface SetConnectionPathEvent {
  type: "SET_CONNECTION_PATH";
  path: FlowPosition[] | null;
}

export interface ApplyServerSyncEvent {
  type: "APPLY_SERVER_SYNC";
  nodeId: string;
  data: Record<string, unknown>;
}

export type LocalCanvasEvent =
  | HydrateProjectEvent
  | SelectEvent
  | HoverEvent
  | SetConnectionPathEvent
  | ApplyServerSyncEvent;

export type CanvasAction = PersistedCanvasCommand | LocalCanvasEvent;

export function isPersistedCanvasCommand(value: {
  type: string;
}): value is PersistedCanvasCommand {
  return (PERSISTED_CANVAS_COMMAND_TYPES as readonly string[]).includes(
    value.type,
  );
}

export function isLocalCanvasEvent(value: {
  type: string;
}): value is LocalCanvasEvent {
  return (LOCAL_CANVAS_EVENT_TYPES as readonly string[]).includes(value.type);
}

/**
 * Serialize a persisted command for HTTP. Local events must never enter the queue.
 */
export function serializePersistedCanvasCommand(
  value: CanvasAction,
): PersistedCanvasCommand {
  if (!isPersistedCanvasCommand(value)) {
    throw new Error(
      `local event ${value.type} cannot be serialized as a persisted canvas command`,
    );
  }
  return value;
}
export * from "./flowCommandReducer.js";
export * from "./flowCommandInverse.js";
export * from "./node-drag-state.js";
export * from "./flowCommandQueue.js";
export * from "./flowCanvasCommandController.js";
export * from "./node-snapshot.js";
export * from "./batch.js";
