import type { Node } from "@xyflow/react";

import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { getNodeFlowAbsolutePosition } from "@canvas/lib/flow/grouping";

/** 画布坐标系下的对齐阈值（进入/离开磁吸均为该距离） */
export const ALIGNMENT_SNAP_THRESHOLD = 16;

/** 虚线向参与对齐节点外延伸的长度 */
export const ALIGNMENT_GUIDE_PADDING = 16;

export const ALIGNMENT_GUIDE_COLOR = "rgba(212, 212, 216, 0.9)";

export const ALIGNMENT_GUIDE_DASH_V = `repeating-linear-gradient(to bottom, ${ALIGNMENT_GUIDE_COLOR} 0 4px, transparent 4px 8px)`;

export const ALIGNMENT_GUIDE_DASH_H = `repeating-linear-gradient(to right, ${ALIGNMENT_GUIDE_COLOR} 0 4px, transparent 4px 8px)`;

export type AlignmentGuideSegment = {
  orientation: "horizontal" | "vertical";
  /** 水平线为 y，竖直线为 x（flow 坐标） */
  pos: number;
  min: number;
  max: number;
};

export type SnapNodeRect = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type NodeAlignmentSnapResult = {
  snappedX: number;
  snappedY: number;
  /** 竖直虚线（X 对齐） */
  vGuides: AlignmentGuideSegment[];
  /** 水平虚线（Y 对齐） */
  hGuides: AlignmentGuideSegment[];
};

function edgesX(x: number, width: number): [number, number, number] {
  return [x, x + width / 2, x + width];
}

function edgesY(y: number, height: number): [number, number, number] {
  return [y, y + height / 2, y + height];
}

export function getNodeSnapRect(node: Node, allNodes: Node[]): SnapNodeRect {
  const measuredWidth = node.measured?.width;
  const measuredHeight = node.measured?.height;

  const width =
    typeof measuredWidth === "number"
      ? measuredWidth
      : typeof node.width === "number"
        ? node.width
        : NODE_DEFAULT_WIDTH;

  const height =
    typeof measuredHeight === "number"
      ? measuredHeight
      : typeof node.height === "number"
        ? node.height
        : NODE_DEFAULT_HEIGHT;

  const abs = getNodeFlowAbsolutePosition(node, allNodes);

  return {
    id: node.id,
    x: abs.x,
    y: abs.y,
    width,
    height,
  };
}

/**
 * 单节点对齐：比较 left/center/right 与 top/center/bottom，取最近且在阈值内的 snap。
 */
export function computeNodeAlignmentSnap(
  dragX: number,
  dragY: number,
  dragWidth: number,
  dragHeight: number,
  others: SnapNodeRect[],
  threshold = ALIGNMENT_SNAP_THRESHOLD,
): NodeAlignmentSnapResult {
  let bestXDistance = Number.POSITIVE_INFINITY;
  let snapDeltaX = 0;
  let guideX = 0;
  let guideYMin = 0;
  let guideYMax = 0;
  let hasXSnap = false;

  let bestYDistance = Number.POSITIVE_INFINITY;
  let snapDeltaY = 0;
  let guideY = 0;
  let guideXMin = 0;
  let guideXMax = 0;
  let hasYSnap = false;

  const dragEdgesX = edgesX(dragX, dragWidth);
  const dragEdgesY = edgesY(dragY, dragHeight);

  for (const other of others) {
    const otherEdgesX = edgesX(other.x, other.width);
    const otherEdgesY = edgesY(other.y, other.height);

    for (let i = 0; i < 3; i += 1) {
      const distance = Math.abs(dragEdgesX[i] - otherEdgesX[i]);
      if (distance <= threshold && distance < bestXDistance) {
        bestXDistance = distance;
        hasXSnap = true;
        snapDeltaX = otherEdgesX[i] - dragEdgesX[i];
        guideX = otherEdgesX[i];
        guideYMin =
          Math.min(dragY, other.y) - ALIGNMENT_GUIDE_PADDING;
        guideYMax =
          Math.max(dragY + dragHeight, other.y + other.height) +
          ALIGNMENT_GUIDE_PADDING;
      }
    }

    for (let j = 0; j < 3; j += 1) {
      const distance = Math.abs(dragEdgesY[j] - otherEdgesY[j]);
      if (distance <= threshold && distance < bestYDistance) {
        bestYDistance = distance;
        hasYSnap = true;
        snapDeltaY = otherEdgesY[j] - dragEdgesY[j];
        guideY = otherEdgesY[j];
        guideXMin =
          Math.min(dragX, other.x) - ALIGNMENT_GUIDE_PADDING;
        guideXMax =
          Math.max(dragX + dragWidth, other.x + other.width) +
          ALIGNMENT_GUIDE_PADDING;
      }
    }
  }

  return {
    snappedX: dragX + (hasXSnap ? snapDeltaX : 0),
    snappedY: dragY + (hasYSnap ? snapDeltaY : 0),
    vGuides: hasXSnap
        ? [
            {
              orientation: "vertical",
              pos: guideX,
              min: guideYMin,
              max: guideYMax,
            },
          ]
        : [],
    hGuides: hasYSnap
        ? [
            {
              orientation: "horizontal",
              pos: guideY,
              min: guideXMin,
              max: guideXMax,
            },
          ]
        : [],
  };
}

export function absoluteFlowToNodePosition(
  abs: { x: number; y: number },
  node: Node,
  allNodes: Node[],
): { x: number; y: number } {
  if (!node.parentId) {
    return { x: abs.x, y: abs.y };
  }

  const parent = allNodes.find((n) => n.id === node.parentId);
  if (!parent) {
    return { x: abs.x, y: abs.y };
  }

  const parentAbs = getNodeFlowAbsolutePosition(parent, allNodes);
  return {
    x: abs.x - parentAbs.x,
    y: abs.y - parentAbs.y,
  };
}
