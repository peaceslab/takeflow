import type { Edge, Node } from "@xyflow/react";

import type {
  CanvasAction,
  FlowCanvasEdge,
  FlowCanvasNode,
  FlowChildPatch,
  FlowNodePatch,
  FlowRegroupGroup,
} from "./commands.js";
import { clearNodeDragging } from "./node-drag-state.js";

export interface FlowCanvasState {
  nodes: Node[];
  edges: Edge[];
  hoveredNodeId?: string | null;
  hoveredEdgeId?: string | null;
  connectionPath?: { x: number; y: number }[] | null;
}

function clonePosition(position: { x: number; y: number }): {
  x: number;
  y: number;
} {
  return { x: position.x, y: position.y };
}

function toReactFlowNode(node: FlowCanvasNode): Node {
  const next: Node = {
    id: node.id,
    type: node.type,
    position: clonePosition(node.position),
    data: { ...node.data },
  };
  if (node.width != null) next.width = node.width;
  if (node.height != null) next.height = node.height;
  if (node.parentId != null) next.parentId = node.parentId;
  return next;
}

function toReactFlowEdge(edge: FlowCanvasEdge): Edge {
  const next: Edge = {
    id: edge.id,
    source: edge.source,
    target: edge.target,
  };
  if (edge.animated != null) next.animated = edge.animated;
  if (edge.data) next.data = { ...edge.data };
  if (edge.sourceHandle !== undefined)
    next.sourceHandle = edge.sourceHandle ?? undefined;
  if (edge.targetHandle !== undefined)
    next.targetHandle = edge.targetHandle ?? undefined;
  return next;
}

function toGroupNode(group: FlowRegroupGroup): Node {
  const next: Node = {
    id: group.id,
    type: "groupNode",
    position: clonePosition(group.position),
    data: { ...group.data },
  };
  if (group.width != null) next.width = group.width;
  if (group.height != null) next.height = group.height;
  return next;
}

function applyChildPatches(
  nodes: Node[],
  patches: FlowChildPatch[] | undefined,
): Node[] {
  if (!patches?.length) return nodes;
  const byId = new Map(patches.map((patch) => [patch.nodeId, patch]));
  return nodes.map((node) => {
    const patch = byId.get(node.id);
    if (!patch) return node;
    return {
      ...node,
      parentId: patch.parentId ?? undefined,
      position: clonePosition(patch.position),
    };
  });
}

function applyNodePatch(node: Node, patch: FlowNodePatch): Node {
  if (
    Object.prototype.hasOwnProperty.call(patch, "parentId") &&
    patch.position == null
  ) {
    throw new Error("patch that changes parentId must include position");
  }

  const next: Node = patch.position
    ? clearNodeDragging({ ...node })
    : { ...node };
  if (patch.position) {
    next.position = clonePosition(patch.position);
  }
  if (patch.data) {
    next.data = { ...node.data, ...patch.data };
  }
  if (patch.width != null) next.width = patch.width;
  if (patch.height != null) next.height = patch.height;
  if (patch.type != null) next.type = patch.type;
  if (Object.prototype.hasOwnProperty.call(patch, "parentId")) {
    next.parentId = patch.parentId ?? undefined;
  }
  return next;
}

function upsertNode(nodes: Node[], node: Node): Node[] {
  const index = nodes.findIndex((item) => item.id === node.id);
  if (index < 0) return [...nodes, node];
  const next = nodes.slice();
  next[index] = { ...nodes[index], ...node, data: node.data };
  return next;
}

function upsertEdge(edges: Edge[], edge: Edge): Edge[] {
  const index = edges.findIndex((item) => item.id === edge.id);
  if (index < 0) return [...edges, edge];
  const next = edges.slice();
  next[index] = { ...edges[index], ...edge, data: edge.data };
  return next;
}

/**
 * Apply an explicit command or local event to React Flow state.
 * Persistence is decided by the caller; this function never infers CRUD.
 */
export function applyCanvasCommand(
  state: FlowCanvasState,
  action: CanvasAction,
): FlowCanvasState {
  switch (action.type) {
    case "create_node":
      return {
        ...state,
        nodes: upsertNode(state.nodes, toReactFlowNode(action.node)),
      };

    case "patch_node":
      return {
        ...state,
        nodes: state.nodes.map((node) =>
          node.id === action.nodeId ? applyNodePatch(node, action.patch) : node,
        ),
      };

    case "create_edge":
      return {
        ...state,
        edges: upsertEdge(state.edges, toReactFlowEdge(action.edge)),
      };

    case "patch_edge":
      return {
        ...state,
        edges: state.edges.map((item) => {
          if (item.id !== action.edgeId) return item;
          const next: Edge = { ...item };
          if (action.patch.source != null) next.source = action.patch.source;
          if (action.patch.target != null) next.target = action.patch.target;
          if (action.patch.animated != null)
            next.animated = action.patch.animated;
          if (action.patch.data)
            next.data = { ...item.data, ...action.patch.data };
          if (action.patch.sourceHandle !== undefined) {
            next.sourceHandle = action.patch.sourceHandle ?? undefined;
          }
          if (action.patch.targetHandle !== undefined) {
            next.targetHandle = action.patch.targetHandle ?? undefined;
          }
          return next;
        }),
      };

    case "delete_elements": {
      const nodeIds = new Set(action.nodeIds);
      const edgeIds = new Set(action.edgeIds);
      return {
        ...state,
        nodes: applyChildPatches(state.nodes, action.childPatches).filter(
          (node) => !nodeIds.has(node.id),
        ),
        edges: state.edges.filter((item) => !edgeIds.has(item.id)),
      };
    }

    case "reconnect_edge":
      return {
        ...state,
        edges: state.edges.map((item) => {
          if (item.id !== action.edgeId) return item;
          const next: Edge = {
            ...item,
            source: action.source,
            target: action.target,
          };
          if (action.sourceHandle !== undefined) {
            next.sourceHandle = action.sourceHandle ?? undefined;
          }
          if (action.targetHandle !== undefined) {
            next.targetHandle = action.targetHandle ?? undefined;
          }
          return next;
        }),
      };

    case "ungroup":
      return {
        ...state,
        nodes: applyChildPatches(state.nodes, action.childPatches).filter(
          (node) => node.id !== action.groupId,
        ),
      };

    case "regroup": {
      const removeIds = new Set(action.removeGroupIds);
      removeIds.add(action.group.id);
      const remaining = state.nodes.filter((node) => !removeIds.has(node.id));
      return {
        ...state,
        nodes: applyChildPatches(
          [toGroupNode(action.group), ...remaining],
          action.childPatches,
        ),
      };
    }

    case "HYDRATE_PROJECT":
      return {
        nodes: action.nodes.map((node) => ({
          ...node,
          data: { ...node.data },
        })),
        edges: action.edges.map((item) => ({
          ...item,
          data: item.data ? { ...item.data } : item.data,
        })),
        hoveredNodeId: null,
        hoveredEdgeId: null,
        connectionPath: null,
      };

    case "SELECT": {
      const nodeIds = new Set(action.nodeIds);
      const edgeIds = new Set(action.edgeIds);
      return {
        ...state,
        nodes: state.nodes.map((node) => ({
          ...node,
          selected: nodeIds.has(node.id),
        })),
        edges: state.edges.map((item) => ({
          ...item,
          selected: edgeIds.has(item.id),
        })),
      };
    }

    case "HOVER":
      return {
        ...state,
        hoveredNodeId: action.nodeId ?? null,
        hoveredEdgeId: action.edgeId ?? null,
      };

    case "SET_CONNECTION_PATH":
      return { ...state, connectionPath: action.path };

    case "APPLY_SERVER_SYNC":
      return {
        ...state,
        nodes: state.nodes.map((node) =>
          node.id === action.nodeId
            ? { ...node, data: { ...node.data, ...action.data } }
            : node,
        ),
      };

    default: {
      const exhaustive: never = action;
      throw new Error(
        `unknown canvas action: ${(exhaustive as { type: string }).type}`,
      );
    }
  }
}
