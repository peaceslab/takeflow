"use client";

import { useCallback, useRef, useState } from "react";
import type { Node, NodeChange, OnNodeDrag } from "@xyflow/react";

import {
  absoluteFlowToNodePosition,
  computeNodeAlignmentSnap,
  getNodeSnapRect,
  type AlignmentGuideSegment,
} from "@canvas/lib/flow/nodeAlignmentSnap";
import { getNodeFlowAbsolutePosition } from "@canvas/lib/flow/grouping";
import { clearNodesDragging } from "@canvas/lib/flow/node-drag-state";

export type FlowAlignmentGuidesState = {
  vGuides: AlignmentGuideSegment[];
  hGuides: AlignmentGuideSegment[];
};

const EMPTY_GUIDES: FlowAlignmentGuidesState = {
  vGuides: [],
  hGuides: [],
};

type UseFlowNodeAlignmentSnapOptions = {
  enabled: boolean;
  getNodes: () => Node[];
  setNodes: (updater: Node[] | ((nodes: Node[]) => Node[])) => void;
};

function mergePointerDragNodes(
  allNodes: Node[],
  draggedIds: Set<string>,
  pointerNodes: Node[],
): Node[] {
  const pointerById = new Map(pointerNodes.map((node) => [node.id, node]));

  return allNodes.map((node) => {
    if (!draggedIds.has(node.id)) {
      return node;
    }

    const pointerNode = pointerById.get(node.id);
    if (!pointerNode) {
      return node;
    }

    return {
      ...node,
      position: pointerNode.position,
    };
  });
}

function computeSnappedAbsPositions(
  draggedIds: Set<string>,
  primaryDraggedNodeId: string,
  snappedX: number,
  snappedY: number,
  deltaX: number,
  deltaY: number,
  pointerAwareNodes: Node[],
): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();

  for (const id of draggedIds) {
    const node = pointerAwareNodes.find((n) => n.id === id);
    if (!node) continue;

    const abs =
      id === primaryDraggedNodeId
        ? { x: snappedX, y: snappedY }
        : (() => {
            const nodeAbs = getNodeFlowAbsolutePosition(node, pointerAwareNodes);
            return { x: nodeAbs.x + deltaX, y: nodeAbs.y + deltaY };
          })();

    map.set(id, abs);
  }

  return map;
}

function computeSnappedPositions(
  draggedIds: Set<string>,
  primaryDraggedNodeId: string,
  snappedX: number,
  snappedY: number,
  deltaX: number,
  deltaY: number,
  pointerAwareNodes: Node[],
): Map<string, { x: number; y: number }> {
  const absMap = computeSnappedAbsPositions(
    draggedIds,
    primaryDraggedNodeId,
    snappedX,
    snappedY,
    deltaX,
    deltaY,
    pointerAwareNodes,
  );
  const map = new Map<string, { x: number; y: number }>();

  for (const [id, abs] of absMap) {
    const node = pointerAwareNodes.find((n) => n.id === id);
    if (!node) continue;

    map.set(id, absoluteFlowToNodePosition(abs, node, pointerAwareNodes));
  }

  return map;
}

/**
 * 节点拖拽对齐虚线 + 磁吸（参考 updream computeSnap）。
 * 与分组 dragStop、网格吸附等业务解耦，仅包装 onNodeDrag* 生命周期。
 */
export function useFlowNodeAlignmentSnap({
  enabled,
  getNodes,
  setNodes,
}: UseFlowNodeAlignmentSnapOptions) {
  const [guides, setGuides] =
    useState<FlowAlignmentGuidesState>(EMPTY_GUIDES);
  const draggedNodeIdsRef = useRef<Set<string>>(new Set());
  /** 拖拽中最后一次磁吸后的节点 position，用于松手时拦截 RF 指针落点 */
  const pendingSnapPositionsRef = useRef<
    Map<string, { x: number; y: number }> | null
  >(null);
  /** 最后一次磁吸后的 flow 绝对坐标，供分组 dragStop 使用（dragStop 后再清） */
  const lastSnappedAbsRef = useRef<
    Map<string, { x: number; y: number }> | null
  >(null);

  const clearGuides = useCallback(() => {
    setGuides(EMPTY_GUIDES);
    draggedNodeIdsRef.current = new Set();
    pendingSnapPositionsRef.current = null;
  }, []);

  const getAlignmentSnapAbs = useCallback(
    () => lastSnappedAbsRef.current,
    [],
  );

  const applySnapToDraggedNodes = useCallback(
    (
      draggedNode: Node,
      draggedIds: Set<string>,
      pointerNodes: Node[],
      options?: { updateGuides?: boolean },
    ): boolean => {
      const updateGuides = options?.updateGuides !== false;
      const allNodes = getNodes();
      const pointerAwareNodes = mergePointerDragNodes(
        allNodes,
        draggedIds,
        pointerNodes,
      );

      const dragRect = getNodeSnapRect(draggedNode, pointerAwareNodes);
      const others = pointerAwareNodes
        .filter((n) => !draggedIds.has(n.id))
        .map((n) => getNodeSnapRect(n, pointerAwareNodes));

      const snap = computeNodeAlignmentSnap(
        dragRect.x,
        dragRect.y,
        dragRect.width,
        dragRect.height,
        others,
      );

      if (updateGuides) {
        setGuides({
          vGuides: snap.vGuides,
          hGuides: snap.hGuides,
        });
      }

      const deltaX = snap.snappedX - dragRect.x;
      const deltaY = snap.snappedY - dragRect.y;
      const hasActiveSnap =
        snap.vGuides.length > 0 || snap.hGuides.length > 0;

      const snappedPositions = hasActiveSnap
        ? computeSnappedPositions(
            draggedIds,
            draggedNode.id,
            snap.snappedX,
            snap.snappedY,
            deltaX,
            deltaY,
            pointerAwareNodes,
          )
        : null;

      const snappedAbsPositions = hasActiveSnap
        ? computeSnappedAbsPositions(
            draggedIds,
            draggedNode.id,
            snap.snappedX,
            snap.snappedY,
            deltaX,
            deltaY,
            pointerAwareNodes,
          )
        : null;

      pendingSnapPositionsRef.current =
        snappedPositions && snappedPositions.size > 0
          ? snappedPositions
          : null;

      lastSnappedAbsRef.current =
        snappedAbsPositions && snappedAbsPositions.size > 0
          ? snappedAbsPositions
          : null;

      if (!snappedPositions || snappedPositions.size === 0) {
        lastSnappedAbsRef.current = null;
        return false;
      }

      setNodes((nodes) =>
        nodes.map((node) => {
          const nextPosition = snappedPositions.get(node.id);
          if (!nextPosition) {
            return node;
          }

          if (
            Math.abs(nextPosition.x - node.position.x) < 0.001 &&
            Math.abs(nextPosition.y - node.position.y) < 0.001
          ) {
            return node;
          }

          return {
            ...node,
            position: nextPosition,
          };
        }),
      );

      return (
        Math.abs(deltaX) >= 0.001 ||
        Math.abs(deltaY) >= 0.001 ||
        hasActiveSnap
      );
    },
    [getNodes, setNodes],
  );

  const wrapOnNodesChange = useCallback(
    (onNodesChange: (changes: NodeChange<Node>[]) => void) =>
      (changes: NodeChange<Node>[]) => {
        const pending = pendingSnapPositionsRef.current;
        if (!enabled || !pending?.size) {
          onNodesChange(changes);
          return;
        }

        let hasDragEnd = false;
        const nextChanges = changes.map((change) => {
          if (change.type !== "position" || change.dragging !== false) {
            return change;
          }

          hasDragEnd = true;
          const snapPos = pending.get(change.id);
          if (!snapPos || !change.position) {
            return change;
          }

          if (
            Math.abs(change.position.x - snapPos.x) < 0.001 &&
            Math.abs(change.position.y - snapPos.y) < 0.001
          ) {
            return change;
          }

          return {
            ...change,
            position: snapPos,
          };
        });

        if (hasDragEnd) {
          pendingSnapPositionsRef.current = null;
        }

        onNodesChange(nextChanges);
      },
    [enabled],
  );

  const handleNodeDragStart = useCallback(
    (
      _event: Parameters<OnNodeDrag<Node>>[0],
      node: Node,
      _nodes: Parameters<OnNodeDrag<Node>>[2],
    ) => {
      void _nodes;
      pendingSnapPositionsRef.current = null;
      lastSnappedAbsRef.current = null;

      if (!enabled) {
        draggedNodeIdsRef.current = new Set();
        return;
      }

      const selectedIds = getNodes()
        .filter((n) => n.selected)
        .map((n) => n.id);

      draggedNodeIdsRef.current =
        node.selected && selectedIds.length > 0
          ? new Set(selectedIds)
          : new Set([node.id]);
    },
    [enabled, getNodes],
  );

  const handleNodeDrag = useCallback(
    (
      _event: Parameters<OnNodeDrag<Node>>[0],
      draggedNode: Node,
      dragNodes: Parameters<OnNodeDrag<Node>>[2],
    ) => {
      if (!enabled) {
        setGuides(EMPTY_GUIDES);
        pendingSnapPositionsRef.current = null;
        lastSnappedAbsRef.current = null;
        return;
      }

      const draggedIds = draggedNodeIdsRef.current;
      if (!draggedIds.has(draggedNode.id)) {
        draggedIds.add(draggedNode.id);
      }

      const pointerNodes =
        dragNodes.length > 0
          ? dragNodes
          : [draggedNode];

      applySnapToDraggedNodes(draggedNode, draggedIds, pointerNodes, {
        updateGuides: true,
      });
    },
    [enabled, applySnapToDraggedNodes],
  );

  const handleNodeDragStop = useCallback(
    (
      _event: Parameters<OnNodeDrag<Node>>[0],
      draggedNode: Node,
      dragNodes: Parameters<OnNodeDrag<Node>>[2],
    ) => {
      const draggedIds = new Set(draggedNodeIdsRef.current);

      if (!enabled || draggedIds.size === 0) {
        setNodes((current) => clearNodesDragging(current));
        clearGuides();
        return;
      }

      const pointerNodes =
        dragNodes.length > 0
          ? dragNodes
          : [draggedNode];

      // RF 在 onNodeDragStop 前会用 dragItem 指针坐标写回；此处同步兜底一次
      applySnapToDraggedNodes(draggedNode, draggedIds, pointerNodes, {
        updateGuides: false,
      });

      setNodes((current) => clearNodesDragging(current));
      clearGuides();
    },
    [enabled, applySnapToDraggedNodes, clearGuides, setNodes],
  );

  return {
    guides,
    handleNodeDrag,
    handleNodeDragStart,
    handleNodeDragStop,
    wrapOnNodesChange,
    getAlignmentSnapAbs,
    clearGuides,
  };
};
