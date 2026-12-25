import type { Connection, Node } from "@xyflow/react";
import { Position } from "@xyflow/react";
import type { InternalNodeBase } from "@xyflow/system";

import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";

const NON_CONNECTABLE_NODE_TYPES = new Set(["groupNode"]);

/** 与 @xyflow/system 合成 Handle 时的默认尺寸一致（parseHandles 缺省为 1） */
const SNAP_HANDLE_SIZE = 1;

function getInternalNodeSize(internal: InternalNodeBase): { width: number; height: number } {
  const userNode = internal.internals.userNode;
  const width =
    typeof internal.measured.width === "number"
      ? internal.measured.width
      : typeof userNode.width === "number"
        ? userNode.width
        : NODE_DEFAULT_WIDTH;
  const height =
    typeof internal.measured.height === "number"
      ? internal.measured.height
      : typeof userNode.height === "number"
        ? userNode.height
        : NODE_DEFAULT_HEIGHT;
  return { width, height };
}

/** 拖线时用 React Flow 内部坐标做命中（与 pointer 坐标系一致，避免包围盒偏大） */
export function getFlowNodeAtPointerFromLookup(
  nodes: Node[],
  nodeLookup: Map<string, InternalNodeBase>,
  point: { x: number; y: number },
  excludeNodeId?: string,
): InternalNodeBase | null {
  // 按 nodes 数组逆序，后渲染（上层）节点优先
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const userNode = nodes[i];
    if (excludeNodeId && userNode.id === excludeNodeId) continue;
    if (!userNode.type || NON_CONNECTABLE_NODE_TYPES.has(userNode.type)) continue;

    const internal = nodeLookup.get(userNode.id);
    if (!internal) continue;

    const abs = internal.internals.positionAbsolute;
    if (!abs) continue;

    const { width, height } = getInternalNodeSize(internal);

    if (
      point.x >= abs.x &&
      point.x <= abs.x + width &&
      point.y >= abs.y &&
      point.y <= abs.y + height
    ) {
      return internal;
    }
  }

  return null;
}

/** 统一的节点包围盒命中（松手 / 拖线共用），返回 user Node */
export function getFlowUserNodeAtPointerFromLookup(
  nodes: Node[],
  nodeLookup: Map<string, InternalNodeBase>,
  point: { x: number; y: number },
  excludeNodeId?: string,
): Node | null {
  return (
    getFlowNodeAtPointerFromLookup(nodes, nodeLookup, point, excludeNodeId)
      ?.internals.userNode ?? null
  );
}

/** 根据 InternalNode 计算 in/out Handle 的 flow 坐标 */
export function resolveSnapHandleFromInternal(
  internal: InternalNodeBase,
  fromHandleType: "source" | "target",
): {
  nodeId: string;
  type: "source" | "target";
  id: string;
  position: Position;
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const userNode = internal.internals.userNode;
  // hitTest 已保证 positionAbsolute 存在
  const abs = internal.internals.positionAbsolute!;
  const { width, height } = getInternalNodeSize(internal);
  const centerY = abs.y + height / 2;

  if (fromHandleType === "source") {
    return {
      nodeId: userNode.id,
      type: "target",
      id: "in",
      position: Position.Left,
      x: abs.x,
      y: centerY,
      width: SNAP_HANDLE_SIZE,
      height: SNAP_HANDLE_SIZE,
    };
  }

  return {
    nodeId: userNode.id,
    type: "source",
    id: "out",
    position: Position.Right,
    x: abs.x + width,
    y: centerY,
    width: SNAP_HANDLE_SIZE,
    height: SNAP_HANDLE_SIZE,
  };
}

/** 从 source/target Handle 拖线松手在目标节点上时，统一连 out → in */
export function buildSnapConnection(
  from: { nodeId: string; handleType: "source" | "target" },
  targetNode: Node,
): Connection | null {
  if (from.nodeId === targetNode.id) return null;

  if (from.handleType === "source") {
    return {
      source: from.nodeId,
      sourceHandle: "out",
      target: targetNode.id,
      targetHandle: "in",
    };
  }

  return {
    source: targetNode.id,
    sourceHandle: "out",
    target: from.nodeId,
    targetHandle: "in",
  };
}
