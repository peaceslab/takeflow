import type { Connection, Edge, Node } from "@xyflow/react";

import type {
  CanvasCommandCause,
  DeleteElementsCommand,
  FlowChildPatch,
  FlowRegroupGroup,
  PersistedCanvasCommand,
  ReconnectEdgeCommand,
  RegroupCommand,
  UngroupCommand,
} from "@canvas/lib/flow/flowCanvasCommands";
import { groupSelectedNodes, regroupSelectedNodes } from "@canvas/lib/flow/grouping";
import { createUuid } from "@canvas/lib/id";
import { snapshotNodeData } from "@canvas/lib/flow/node-snapshot";

function clonePosition(position: { x: number; y: number }): { x: number; y: number } {
  return { x: position.x, y: position.y };
}

function newCommandId(): string {
  return createUuid();
}

export function absoluteChildPosition(
  group: Pick<Node, "position">,
  child: Pick<Node, "position">,
): { x: number; y: number } {
  return {
    x: group.position.x + child.position.x,
    y: group.position.y + child.position.y,
  };
}

export function toDeleteElementsRequest(params: {
  nodeIds?: string[];
  edgeIds?: string[];
}): {
  nodes?: { id: string }[];
  edges?: { id: string }[];
} {
  const request: {
    nodes?: { id: string }[];
    edges?: { id: string }[];
  } = {};
  if (params.nodeIds?.length) {
    request.nodes = params.nodeIds.map((id) => ({ id }));
  }
  if (params.edgeIds?.length) {
    request.edges = params.edgeIds.map((id) => ({ id }));
  }
  return request;
}

export function collectConnectedEdgeIds(
  edges: Edge[],
  nodeIds: Iterable<string>,
): string[] {
  const nodes = new Set(nodeIds);
  return edges
    .filter((edge) => nodes.has(edge.source) || nodes.has(edge.target))
    .map((edge) => edge.id);
}

export function requestDeleteIncomingEdges(params: {
  deleteElements: (opts: {
    nodes?: { id: string }[];
    edges?: { id: string }[];
  }) => unknown;
  edges: Edge[];
  sourceNodeId: string;
  targetNodeId: string;
}): void {
  const edgeIds = params.edges
    .filter(
      (edge) =>
        edge.source === params.sourceNodeId && edge.target === params.targetNodeId,
    )
    .map((edge) => edge.id);
  if (edgeIds.length === 0) return;
  void params.deleteElements(toDeleteElementsRequest({ edgeIds }));
}

export function buildUngroupChildPatches(
  nodes: Node[],
  groupId: string,
): FlowChildPatch[] {
  const group = nodes.find((node) => node.id === groupId && node.type === "groupNode");
  if (!group) return [];
  return nodes
    .filter((node) => node.parentId === groupId)
    .map((node) => ({
      nodeId: node.id,
      parentId: null,
      position: absoluteChildPosition(group, node),
    }));
}

export function buildDeleteChildPatches(
  nodes: Node[],
  deletingNodeIds: string[],
): FlowChildPatch[] | undefined {
  const deleting = new Set(deletingNodeIds);
  const patches: FlowChildPatch[] = [];
  for (const node of nodes) {
    if (node.type !== "groupNode" || !deleting.has(node.id)) continue;
    for (const child of nodes) {
      if (child.parentId !== node.id || deleting.has(child.id)) continue;
      patches.push({
        nodeId: child.id,
        parentId: null,
        position: absoluteChildPosition(node, child),
      });
    }
  }
  return patches.length > 0 ? patches : undefined;
}

export function resolveDeleteNodeIds(deletingNodes: Node[]): string[] {
  const deletingIds = new Set(deletingNodes.map((node) => node.id));
  return deletingNodes
    .filter((node) => {
      if (!node.parentId || !deletingIds.has(node.parentId)) return true;
      if (node.selected === true) return true;
      const parent = deletingNodes.find((item) => item.id === node.parentId);
      return parent?.type !== "groupNode";
    })
    .map((node) => node.id);
}

export function buildDeleteElementsFromRemoved(
  projectId: string,
  deletingNodes: Node[],
  deletingEdges: Edge[],
  allNodes: Node[],
  allEdges: Edge[],
  cause: CanvasCommandCause = "user",
): DeleteElementsCommand {
  const nodeIds = resolveDeleteNodeIds(deletingNodes);
  const deletingIdSet = new Set(nodeIds);
  const promotedIds = new Set(
    deletingNodes.map((node) => node.id).filter((id) => !deletingIdSet.has(id)),
  );
  const edgeIds = new Set<string>();
  for (const edge of deletingEdges) {
    if (promotedIds.has(edge.source) || promotedIds.has(edge.target)) continue;
    edgeIds.add(edge.id);
  }
  for (const edgeId of collectConnectedEdgeIds(allEdges, nodeIds)) {
    edgeIds.add(edgeId);
  }
  const command: DeleteElementsCommand = {
    type: "delete_elements",
    commandId: newCommandId(),
    projectId,
    cause,
    nodeIds,
    edgeIds: [...edgeIds],
  };
  const childPatches = buildDeleteChildPatches(allNodes, nodeIds);
  if (childPatches) command.childPatches = childPatches;
  return command;
}

export function buildUngroupCommand(
  projectId: string,
  nodes: Node[],
  groupId: string,
): UngroupCommand | null {
  if (!nodes.some((node) => node.id === groupId && node.type === "groupNode")) {
    return null;
  }
  return {
    type: "ungroup",
    commandId: newCommandId(),
    projectId,
    cause: "grouping",
    groupId,
    childPatches: buildUngroupChildPatches(nodes, groupId),
  };
}

function toRegroupGroup(node: Node): FlowRegroupGroup {
  const group: FlowRegroupGroup = {
    id: node.id,
    type: "groupNode",
    position: clonePosition(node.position),
    data: snapshotNodeData(node.data) as Record<string, unknown>,
  };
  if (node.width != null) group.width = node.width;
  if (node.height != null) group.height = node.height;
  return group;
}

function commandFromRegroupResult(
  projectId: string,
  before: Node[],
  after: Node[],
  groupId: string,
): RegroupCommand | null {
  const group = after.find((node) => node.id === groupId && node.type === "groupNode");
  if (!group) return null;
  const afterIds = new Set(after.map((node) => node.id));
  const removeGroupIds = before
    .filter((node) => node.type === "groupNode" && !afterIds.has(node.id))
    .map((node) => node.id);
  const childPatches: FlowChildPatch[] = after
    .filter((node) => node.parentId === groupId)
    .map((node) => ({
      nodeId: node.id,
      parentId: groupId,
      position: clonePosition(node.position),
    }));
  return {
    type: "regroup",
    commandId: newCommandId(),
    projectId,
    cause: "grouping",
    removeGroupIds,
    group: toRegroupGroup(group),
    childPatches,
  };
}

export function buildGroupCommand(
  projectId: string,
  nodes: Node[],
  groupId: string,
  groupName?: string,
): RegroupCommand | null {
  const next = groupSelectedNodes(nodes, groupId, groupName ? { name: groupName } : {});
  if (next === nodes) return null;
  return commandFromRegroupResult(projectId, nodes, next, groupId);
}

export function buildRegroupCommand(
  projectId: string,
  nodes: Node[],
  groupId: string,
  groupName?: string,
): RegroupCommand | null {
  const next = regroupSelectedNodes(nodes, groupId, groupName ? { name: groupName } : {});
  if (next === nodes) return null;
  return commandFromRegroupResult(projectId, nodes, next, groupId);
}

export function toReconnectEdgeFromConnection(
  projectId: string,
  oldEdge: Pick<Edge, "id" | "sourceHandle" | "targetHandle">,
  connection: Connection,
): ReconnectEdgeCommand {
  const command: ReconnectEdgeCommand = {
    type: "reconnect_edge",
    commandId: newCommandId(),
    projectId,
    cause: "edge_reconnect",
    edgeId: oldEdge.id,
    source: connection.source,
    target: connection.target,
  };
  if (connection.sourceHandle !== undefined) {
    command.sourceHandle = connection.sourceHandle;
  }
  if (connection.targetHandle !== undefined) {
    command.targetHandle = connection.targetHandle;
  }
  return command;
}

export function buildToolRollbackCommand(
  projectId: string,
  nodeIds: string[],
  nodes: Node[],
  edges: Edge[],
): DeleteElementsCommand {
  const existing = new Set(nodeIds.filter(Boolean));
  const command = buildDeleteElementsFromRemoved(
    projectId,
    nodes.filter((node) => existing.has(node.id)),
    [],
    nodes,
    edges,
    "tool_rollback",
  );
  command.nodeIds = [...existing];
  return command;
}

export type ConfirmDeleteElementsResult =
  | boolean
  | {
      nodes: Node[];
      edges: Edge[];
    };

export async function confirmDeleteElements(params: {
  projectId: string;
  deletingNodes: Node[];
  deletingEdges: Edge[];
  allNodes: Node[];
  allEdges: Edge[];
  submitOperation: (command: PersistedCanvasCommand) => Promise<boolean>;
  onError?: (message: string) => void;
}): Promise<ConfirmDeleteElementsResult> {
  const command = buildDeleteElementsFromRemoved(
    params.projectId,
    params.deletingNodes,
    params.deletingEdges,
    params.allNodes,
    params.allEdges,
  );
  if (command.nodeIds.length === 0 && command.edgeIds.length === 0) {
    return true;
  }
  const ok = await params.submitOperation(command);
  if (!ok) {
    params.onError?.("删除失败，请重试");
    return false;
  }
  const nodeIds = new Set(command.nodeIds);
  const edgeIds = new Set(command.edgeIds);
  return {
    nodes: params.deletingNodes.filter((node) => nodeIds.has(node.id)),
    edges: params.allEdges.filter((edge) => edgeIds.has(edge.id)),
  };
}

export async function rollbackFlushedToolNodes(params: {
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  projectId?: string;
  nodeIds: string[];
  getNodes: () => Node[];
  getEdges: () => Edge[];
}): Promise<boolean> {
  const nodeIds = params.nodeIds.filter(Boolean);
  if (nodeIds.length === 0) return true;
  if (!params.submitOperation || !params.projectId) return false;
  const command = buildToolRollbackCommand(
    params.projectId,
    nodeIds,
    params.getNodes(),
    params.getEdges(),
  );
  return params.submitOperation(command);
}
