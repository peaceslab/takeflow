import type { Edge, Node } from "@xyflow/react";

import type {
  ApplyServerSyncEvent,
  CanvasAction,
  CanvasCommandCause,
  CreateEdgeCommand,
  CreateNodeCommand,
  FlowCanvasEdge,
  FlowCanvasNode,
  FlowNodePatch,
  PatchNodeCommand,
} from "@canvas/lib/flow/flowCanvasCommands";
import { createUuid } from "@canvas/lib/id";
import { snapshotNodeData } from "@canvas/lib/flow/node-snapshot";

function clonePosition(position: { x: number; y: number }): { x: number; y: number } {
  return { x: position.x, y: position.y };
}

function asDataRecord(data: Node["data"] | undefined): Record<string, unknown> {
  return snapshotNodeData(data) as Record<string, unknown>;
}

export function toCreateNodeCommand(
  projectId: string,
  node: Node,
  cause: CanvasCommandCause,
): CreateNodeCommand {
  const payload: FlowCanvasNode = {
    id: node.id,
    type: node.type ?? "textNode",
    position: clonePosition(node.position),
    data: asDataRecord(node.data),
  };
  if (node.width != null) payload.width = node.width;
  if (node.height != null) payload.height = node.height;
  if (node.parentId !== undefined) payload.parentId = node.parentId ?? null;
  return {
    type: "create_node",
    commandId: createUuid(),
    projectId,
    cause,
    node: payload,
  };
}

export function toCreateEdgeCommand(
  projectId: string,
  edge: Edge,
  cause: CanvasCommandCause,
): CreateEdgeCommand {
  const payload: FlowCanvasEdge = {
    id: edge.id,
    source: edge.source,
    target: edge.target,
  };
  if (edge.animated != null) payload.animated = edge.animated;
  if (edge.data) payload.data = { ...edge.data };
  if (edge.sourceHandle !== undefined) payload.sourceHandle = edge.sourceHandle ?? null;
  if (edge.targetHandle !== undefined) payload.targetHandle = edge.targetHandle ?? null;
  return {
    type: "create_edge",
    commandId: createUuid(),
    projectId,
    cause,
    edge: payload,
  };
}

export function toPatchNodeCommand(
  projectId: string,
  nodeId: string,
  patch: FlowNodePatch,
  cause: CanvasCommandCause = "user",
): PatchNodeCommand {
  if (Object.prototype.hasOwnProperty.call(patch, "parentId") && patch.position == null) {
    throw new Error("patch that changes parentId must include position");
  }
  return {
    type: "patch_node",
    commandId: createUuid(),
    projectId,
    cause,
    nodeId,
    patch,
  };
}

export function dispatchCreatedNodesAndEdges(
  dispatchCommand: (action: CanvasAction) => void,
  projectId: string,
  nodes: Node[],
  edges: Edge[],
  cause: CanvasCommandCause = "user",
): void {
  for (const node of nodes) {
    dispatchCommand(toCreateNodeCommand(projectId, node, cause));
  }
  for (const edge of edges) {
    dispatchCommand(toCreateEdgeCommand(projectId, edge, cause));
  }
}

export function buildNodeDataPatch(
  dataUpdates: Record<string, unknown>,
  size?: { width?: number; height?: number },
): FlowNodePatch | null {
  const patch: FlowNodePatch = {};
  if (Object.keys(dataUpdates).length > 0) {
    patch.data = dataUpdates;
  }
  if (size?.width !== undefined) patch.width = size.width;
  if (size?.height !== undefined) patch.height = size.height;
  return Object.keys(patch).length > 0 ? patch : null;
}

export function toApplyServerSync(
  nodeId: string,
  data: Record<string, unknown>,
): ApplyServerSyncEvent {
  return { type: "APPLY_SERVER_SYNC", nodeId, data };
}

export function dispatchNodeDataPatch(
  dispatchCommand: (
    action: CanvasAction,
    options?: { skipHistory?: boolean },
  ) => void,
  projectId: string,
  nodeId: string,
  dataUpdates: Record<string, unknown>,
  size?: { width?: number; height?: number },
  cause: CanvasCommandCause = "user",
  options?: { skipHistory?: boolean },
): void {
  const patch = buildNodeDataPatch(dataUpdates, size);
  if (!patch) return;
  dispatchCommand(toPatchNodeCommand(projectId, nodeId, patch, cause), options);
}

function positionsEqual(
  a: { x: number; y: number } | undefined,
  b: { x: number; y: number } | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y;
}

/**
 * 交互完成后对比前后图，只对变化字段发 patch_node（含 parentId+position）。
 * 同一次手势里的多个节点合成一批：落库仍是多条 patch，撤销栈只占一层。
 * before 同时作为逆命令的 prior：拖拽期间本地 nodes 已是新位置，
 * 不显式传就会算出一条撤销后原地不动的空历史。
 */
export function dispatchPatchesForNodeChanges(
  dispatchCommands: (
    actions: readonly CanvasAction[],
    options?: { priorNodes?: Node[] },
  ) => void,
  projectId: string,
  before: Node[],
  after: Node[],
  cause: CanvasCommandCause = "user",
): void {
  const beforeMap = new Map(before.map((node) => [node.id, node]));
  const commands: CanvasAction[] = [];
  for (const node of after) {
    const prev = beforeMap.get(node.id);
    if (!prev) continue;
    const patch: FlowNodePatch = {};
    const prevParent = prev.parentId ?? null;
    const nextParent = node.parentId ?? null;
    const parentChanged = prevParent !== nextParent;
    if (!positionsEqual(prev.position, node.position) || parentChanged) {
      patch.position = clonePosition(node.position);
    }
    if (parentChanged) {
      patch.parentId = nextParent;
    }
    if (prev.width !== node.width && node.width != null) {
      patch.width = node.width;
    }
    if (prev.height !== node.height && node.height != null) {
      patch.height = node.height;
    }
    if (Object.keys(patch).length === 0) continue;
    commands.push(toPatchNodeCommand(projectId, node.id, patch, cause));
  }
  if (commands.length === 0) return;
  dispatchCommands(commands, { priorNodes: before });
}

function asUnknownRecord(value: Node["data"] | undefined): Record<string, unknown> {
  return (value ?? {}) as Record<string, unknown>;
}

export function pickChangedNodeData(
  previous: Node["data"] | undefined,
  next: Node["data"] | undefined,
): Record<string, unknown> {
  const prev = asUnknownRecord(previous);
  const following = asUnknownRecord(next);
  const data: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(following)]);
  for (const key of keys) {
    if (prev[key] !== following[key]) {
      data[key] = following[key];
    }
  }
  return data;
}

/**
 * 任务状态先写进画面，再写成 patch_node 落进本地画布。
 * 不进撤销栈：生成完成不是一次用户编辑。
 */
export function dispatchServerSyncForNodeDataChanges(
  dispatchCommand: (action: CanvasAction, options?: { skipHistory?: boolean }) => void,
  projectId: string,
  before: Node[],
  after: Node[] | null | undefined,
): void {
  if (!after) return;
  const beforeMap = new Map(before.map((node) => [node.id, node]));
  for (const node of after) {
    const prev = beforeMap.get(node.id);
    if (!prev) continue;
    const data = pickChangedNodeData(prev.data, node.data);
    if (Object.keys(data).length === 0) continue;
    dispatchCommand(toApplyServerSync(node.id, data));
    if (projectId && projectId !== "new") {
      dispatchNodeDataPatch(dispatchCommand, projectId, node.id, data, undefined, "tool", {
        skipHistory: true,
      });
    }
  }
}

/** 生成请求返回任务号后，立刻把任务号写上节点并落库，刷新后才能接着查。 */
export function dispatchGenerationTaskBind(
  dispatchCommand: ((action: CanvasAction, options?: { skipHistory?: boolean }) => void) | undefined,
  projectId: string,
  nodeId: string,
  taskId: string,
) {
  if (!dispatchCommand) return;
  const data = { task_id: taskId, status: "pending" };
  dispatchCommand(toApplyServerSync(nodeId, data));
  if (!projectId || projectId === "new") return;
  dispatchNodeDataPatch(dispatchCommand, projectId, nodeId, data, undefined, "tool", {
    skipHistory: true,
  });
}

/**
 * 客户端写入的 result/metadata 必须发 patch_node，不能再指望 autosave。
 * 合规 URI / realtime 回填不是用户手势，默认 skipHistory，避免占一层 Ctrl+Z。
 */
export function dispatchChangedNodeDataPatches(
  dispatchCommand: (
    action: CanvasAction,
    options?: { skipHistory?: boolean },
  ) => void,
  projectId: string,
  before: Node[],
  after: Node[],
  cause: CanvasCommandCause = "user",
  options?: { skipHistory?: boolean },
): void {
  const beforeMap = new Map(before.map((node) => [node.id, node]));
  for (const node of after) {
    const prev = beforeMap.get(node.id);
    if (!prev) continue;
    const data = pickChangedNodeData(prev.data, node.data);
    if (Object.keys(data).length === 0) continue;
    dispatchNodeDataPatch(
      dispatchCommand,
      projectId,
      node.id,
      data,
      undefined,
      cause,
      { skipHistory: options?.skipHistory ?? true },
    );
  }
}
