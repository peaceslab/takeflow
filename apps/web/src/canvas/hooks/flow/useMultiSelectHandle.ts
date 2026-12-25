"use client";

/**
 * 多选节点批量连线 Hook
 *
 * 框选多个节点后，选区右侧会显示一个"+"浮层按钮。
 * - 点击：直接弹出节点类型菜单
 * - 拖拽：从每个选中节点右侧拉出贝塞尔预览线，松手后：
 *   - 落在已有节点上 → 批量连线到该节点
 *   - 落在空白处 → 弹出节点类型菜单，选择后创建新节点并批量连线
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Node } from "@xyflow/react";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { getNodeFlowAbsolutePosition } from "@canvas/lib/flow/grouping";

export interface UseMultiSelectHandleOptions {
  /** 画布中所有节点（用于计算子节点的绝对坐标） */
  nodes: Node[];
  /** 画布 wrapper 的 DOMRect，用于坐标转换 */
  canvasRect: DOMRect | null;
  /** 以编程方式获取当前视口（不订阅，避免全量重渲染） */
  getViewport: () => { x: number; y: number; zoom: number };
  /** 屏幕坐标 → Flow 坐标转换 */
  screenToFlowPosition: (p: { x: number; y: number }) => {
    x: number;
    y: number;
  };
  /** 松手落在已有节点上时的回调 */
  onConnectToExistingNode: (targetNodeId: string) => void;
  /** 松手落在空白处时的回调 */
  onConnectToEmpty: (
    screenPos: { x: number; y: number },
    flowPos: { x: number; y: number },
  ) => void;
}

export interface UseMultiSelectHandleReturn {
  /** 是否正在拖拽 */
  isDragging: boolean;
  /**
   * 需要渲染的预览路径：
   * - 拖拽中：实时计算的路径
   * - 松手落空/菜单打开中：冻结的最后一帧路径（保持线条可见直到菜单关闭）
   */
  previewPaths: string[];
  /** 绑定在"+"按钮上的 pointerdown 处理器 */
  handlePointerDown: (e: React.PointerEvent) => void;
  /** 菜单关闭时调用，清除冻结路径 */
  clearFrozenPaths: () => void;
}

/** 获取节点的测量尺寸（与 FlowCanvasShellViewportBlock 保持一致） */
function getNodeSize(node: Node): { width: number; height: number } {
  const measured = (
    node as unknown as { measured?: { width?: number; height?: number } }
  ).measured;
  const width =
    typeof measured?.width === "number"
      ? measured.width
      : typeof node.width === "number"
        ? node.width
        : NODE_DEFAULT_WIDTH;
  const height =
    typeof measured?.height === "number"
      ? measured.height
      : typeof node.height === "number"
        ? node.height
        : NODE_DEFAULT_HEIGHT;
  return { width, height };
}

/**
 * 计算贝塞尔路径字符串（wrapper 坐标系，与 quickAddPreviewPath 风格一致）
 * - start: 节点右边缘中心（flow → wrapper 坐标）
 * - end: 鼠标位置（client → wrapper 坐标）
 */
function buildBezierPath(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): string {
  const controlOffset = Math.max(Math.abs(endX - startX) * 0.35, 80);
  const c1x = startX + controlOffset;
  const c2x = endX - controlOffset;
  return `M ${startX},${startY} C ${c1x},${startY} ${c2x},${endY} ${endX},${endY}`;
}

export function useMultiSelectHandle({
  nodes,
  canvasRect,
  getViewport,
  screenToFlowPosition,
  onConnectToExistingNode,
  onConnectToEmpty,
}: UseMultiSelectHandleOptions): UseMultiSelectHandleReturn {
  const [isDragging, setIsDragging] = useState(false);
  /** 拖拽中实时计算的路径 */
  const [activePreviewPaths, setActivePreviewPaths] = useState<string[]>([]);
  /**
   * 松手落空时冻结的路径——在 HandleMenu 打开期间保持线条可见，
   * 菜单关闭后由 clearFrozenPaths() 清除。
   */
  const [frozenPreviewPaths, setFrozenPreviewPaths] = useState<string[]>([]);

  // 用 ref 保存最新的 nodes 和 canvasRect，避免在事件监听器内用到旧闭包值
  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  const canvasRectRef = useRef(canvasRect);
  useEffect(() => {
    canvasRectRef.current = canvasRect;
  }, [canvasRect]);

  const onConnectToExistingNodeRef = useRef(onConnectToExistingNode);
  useEffect(() => {
    onConnectToExistingNodeRef.current = onConnectToExistingNode;
  }, [onConnectToExistingNode]);

  const onConnectToEmptyRef = useRef(onConnectToEmpty);
  useEffect(() => {
    onConnectToEmptyRef.current = onConnectToEmpty;
  }, [onConnectToEmpty]);

  const screenToFlowPositionRef = useRef(screenToFlowPosition);
  useEffect(() => {
    screenToFlowPositionRef.current = screenToFlowPosition;
  }, [screenToFlowPosition]);

  const getViewportRef = useRef(getViewport);
  useEffect(() => {
    getViewportRef.current = getViewport;
  }, [getViewport]);

  /**
   * 计算每个选中节点右边缘中心的 wrapper 坐标，
   * 再结合鼠标位置生成贝塞尔路径数组
   */
  const computePaths = useCallback(
    (clientX: number, clientY: number): string[] => {
      const rect = canvasRectRef.current;
      if (!rect) return [];

      const { x: vpX, y: vpY, zoom } = getViewportRef.current();
      const allNodes = nodesRef.current;
      const selectedNodes = allNodes.filter((n) => n.selected);

      const endX = clientX - rect.left;
      const endY = clientY - rect.top;

      return selectedNodes.map((node) => {
        const { width, height } = getNodeSize(node);
        const abs =
          node.type === "groupNode"
            ? node.position
            : getNodeFlowAbsolutePosition(node, allNodes);

        const nodeRightFlowX = abs.x + width;
        const nodeCenterFlowY = abs.y + height / 2;

        const startX = nodeRightFlowX * zoom + vpX;
        const startY = nodeCenterFlowY * zoom + vpY;

        return buildBezierPath(startX, startY, endX, endY);
      });
    },
    [],
  );

  const clearFrozenPaths = useCallback(() => {
    setFrozenPreviewPaths([]);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      // 阻止事件冒泡，避免触发画布框选
      e.stopPropagation();
      e.preventDefault();

      // 清除之前可能残留的冻结路径
      setFrozenPreviewPaths([]);
      setIsDragging(true);
      setActivePreviewPaths([]);

      const onPointerMove = (moveEvent: PointerEvent) => {
        const paths = computePaths(moveEvent.clientX, moveEvent.clientY);
        setActivePreviewPaths(paths);
      };

      const onPointerUp = (upEvent: PointerEvent) => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);

        // 取最后一帧路径，用于落空时冻结
        const lastPaths = computePaths(upEvent.clientX, upEvent.clientY);

        setIsDragging(false);
        setActivePreviewPaths([]);

        // 判断松手位置是否在已有节点上
        const elements = document.elementsFromPoint(
          upEvent.clientX,
          upEvent.clientY,
        );
        const nodeEl = elements.find(
          (el) =>
            el.classList.contains("react-flow__node") ||
            el.closest(".react-flow__node") !== null,
        );

        // 找到最近的 .react-flow__node 元素，取其 data-id
        const reactFlowNodeEl = nodeEl?.classList.contains("react-flow__node")
          ? nodeEl
          : (nodeEl?.closest(".react-flow__node") ?? null);

        const targetNodeId = reactFlowNodeEl?.getAttribute("data-id");

        if (targetNodeId) {
          // 落在已有节点上 → 直接连线，无需保留线条
          onConnectToExistingNodeRef.current(targetNodeId);
          return;
        }

        // 落在空白处，检查是否在画布范围内
        const rect = canvasRectRef.current;
        if (!rect) return;

        const isInCanvas =
          upEvent.clientX >= rect.left &&
          upEvent.clientX <= rect.right &&
          upEvent.clientY >= rect.top &&
          upEvent.clientY <= rect.bottom;

        if (!isInCanvas) return;

        // 冻结最后一帧路径，使线条在 HandleMenu 打开期间保持可见
        setFrozenPreviewPaths(lastPaths);

        const screenPos = { x: upEvent.clientX, y: upEvent.clientY };
        const flowPos = screenToFlowPositionRef.current(screenPos);
        onConnectToEmptyRef.current(screenPos, flowPos);
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
    },
    [computePaths],
  );

  // 对外暴露的路径：拖拽中用实时路径，否则用冻结路径
  const previewPaths = isDragging ? activePreviewPaths : frozenPreviewPaths;

  return { isDragging, previewPaths, clearFrozenPaths, handlePointerDown };
}
