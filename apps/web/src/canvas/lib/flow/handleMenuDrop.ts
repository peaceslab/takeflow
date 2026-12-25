import type { Node } from "@xyflow/react";

import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { getNodeFlowAbsolutePosition } from "@canvas/lib/flow/grouping";

function getNodeSize(node: Node): { width: number; height: number } {
  const width =
    typeof node.measured?.width === "number"
      ? node.measured.width
      : typeof node.width === "number"
        ? node.width
        : NODE_DEFAULT_WIDTH;
  const height =
    typeof node.measured?.height === "number"
      ? node.measured.height
      : typeof node.height === "number"
        ? node.height
        : NODE_DEFAULT_HEIGHT;
  return { width, height };
}

/** 组内节点的 position 是相对父组的，预览线必须用画布绝对坐标。 */
export function resolveHandleMenuAnchor(
  node: Node,
  allNodes: Node[],
  handleType: "source" | "target",
  size: { width: number; height: number },
): { x: number; y: number } {
  const abs = getNodeFlowAbsolutePosition(node, allNodes);
  return {
    x: handleType === "source" ? abs.x + size.width : abs.x,
    y: abs.y + size.height / 2,
  };
}

/** 松手在分组空白处仍要弹出创建菜单；落在普通节点上则不弹。 */
export function shouldSuppressHandleMenuForNode(nodeType: string | undefined): boolean {
  return Boolean(nodeType) && nodeType !== "groupNode";
}

function findInnermostGroupAtFlowPoint(
  nodes: Node[],
  point: { x: number; y: number },
): Node | null {
  let best: { node: Node; area: number } | null = null;
  for (const node of nodes) {
    if (node.type !== "groupNode") continue;
    const abs = getNodeFlowAbsolutePosition(node, nodes);
    const { width, height } = getNodeSize(node);
    const inside =
      point.x >= abs.x &&
      point.x <= abs.x + width &&
      point.y >= abs.y &&
      point.y <= abs.y + height;
    if (!inside) continue;
    const area = width * height;
    if (!best || area < best.area) best = { node, area };
  }
  return best?.node ?? null;
}

/**
 * 落点在分组内时，新节点挂到该组，position 改成组内相对坐标。
 * 落在分组外则保持画布绝对坐标。
 */
export function resolveHandleMenuCreatePlacement(
  nodes: Node[],
  flowPoint: { x: number; y: number },
): { position: { x: number; y: number }; parentId?: string } {
  const group = findInnermostGroupAtFlowPoint(nodes, flowPoint);
  if (!group) return { position: flowPoint };
  const abs = getNodeFlowAbsolutePosition(group, nodes);
  return {
    position: { x: flowPoint.x - abs.x, y: flowPoint.y - abs.y },
    parentId: group.id,
  };
}
