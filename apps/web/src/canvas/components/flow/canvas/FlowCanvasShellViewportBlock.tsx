"use client";

import { useTranslations } from "next-intl";

import { useMemo } from "react";
import type React from "react";
import { useViewport, type Node } from "@xyflow/react";

import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { resolveHandleMenuAnchor } from "@canvas/lib/flow/handleMenuDrop";
import {
  getNodeFlowAbsolutePosition,
  getEffectiveSelectedNodes,
  isSingleGroupOnlySelection,
  resolveSelectionLayoutTarget,
} from "@canvas/lib/flow/grouping";
import {
  expandBatchCandidateNodes,
  extractDownloadItemsForBulk,
} from "@canvas/lib/flow/nodeCapabilities";

import { FlowCanvasStage } from "@canvas/components/flow/canvas/FlowCanvasStage";
import { FlowCanvasOverlays } from "@canvas/components/flow/canvas/FlowCanvasOverlays";
import type { FlowCanvasOverlaysProps } from "@canvas/components/flow/canvas/FlowCanvasOverlays";
import type { FlowCanvasStageProps } from "@canvas/components/flow/canvas/FlowCanvasStage";
import type { HandleMenuState } from "@canvas/hooks/flow/canvas/useFlowCanvasController";

type GroupToolbarStatic =
  | { visible: false }
  | {
      visible: true;
      flowCenterX: number;
      flowTopY: number;
      showGroupButton: boolean;
      showLayoutButton: boolean;
      downloadCount: number;
      showDownloadButton: boolean;
      downloadDisabled: boolean;
      downloadTooltip: string;
    };

export type FlowCanvasShellViewportBlockProps = {
  canvasRect: DOMRect | null;
  reactFlowWrapperRect: DOMRect | null;
  nodes: Node[];
  handleMenuState: HandleMenuState | null;
  /** 多选拖拽时的贝塞尔预览路径（由 Shell 的 useMultiSelectHandle 计算，经此转发给 Stage） */
  multiSelectPreviewPaths: string[] | null;
  /** 多选"+"按钮的 pointerdown 处理器（由 Shell 的 useMultiSelectHandle 提供） */
  onMultiSelectHandlePointerDown: (e: React.PointerEvent) => void;
  stageProps: Omit<
    FlowCanvasStageProps,
    "quickAddPreviewPath" | "multiSelectPreviewPaths"
  >;
  overlayProps: Omit<
    FlowCanvasOverlaysProps,
    | "groupToolbar"
    | "multiSelectHandlePosition"
    | "onMultiSelectHandlePointerDown"
  >;
};

/**
 * 将 useViewport 及依赖视口的 overlay 计算隔离在此子树内，
 * 避免 FlowCanvasShell 在平移时整壳重渲染。
 */
export function FlowCanvasShellViewportBlock({
  canvasRect,
  reactFlowWrapperRect,
  nodes,
  handleMenuState,
  multiSelectPreviewPaths,
  onMultiSelectHandlePointerDown,
  stageProps,
  overlayProps,
}: FlowCanvasShellViewportBlockProps) {
  const t = useTranslations("flow");
  const { x: viewportX, y: viewportY, zoom } = useViewport();

  const quickAddPreviewPath = useMemo(() => {
    if (!handleMenuState?.showPreviewLine) return null;

    const sourceNode = nodes.find((node) => node.id === handleMenuState.nodeId);
    if (!sourceNode) return null;

    const wrapperRect = reactFlowWrapperRect;
    if (!wrapperRect) return null;

    const measured = (
      sourceNode as unknown as {
        measured?: { width?: number; height?: number };
      }
    ).measured;

    const nodeWidth =
      typeof measured?.width === "number"
        ? measured.width
        : typeof sourceNode.width === "number"
          ? sourceNode.width
          : sourceNode.type === "textNode"
            ? NODE_DEFAULT_HEIGHT
            : NODE_DEFAULT_WIDTH;

    const nodeHeight =
      typeof measured?.height === "number"
        ? measured.height
        : typeof sourceNode.height === "number"
          ? sourceNode.height
          : NODE_DEFAULT_HEIGHT;

    const anchor = resolveHandleMenuAnchor(sourceNode, nodes, handleMenuState.handleType, {
      width: nodeWidth,
      height: nodeHeight,
    });
    const handleFlowX = anchor.x;
    const handleFlowY = anchor.y;

    const sx = handleFlowX * zoom + viewportX;
    const sy = handleFlowY * zoom + viewportY;
    const tx = handleMenuState.screenPosition.x - wrapperRect.left;
    const ty = handleMenuState.screenPosition.y - wrapperRect.top;

    const controlOffset = Math.max(Math.abs(tx - sx) * 0.35, 80);
    const c1x =
      handleMenuState.handleType === "source"
        ? sx + controlOffset
        : sx - controlOffset;
    const c2x =
      handleMenuState.handleType === "source"
        ? tx - controlOffset
        : tx + controlOffset;

    return `M ${sx},${sy} C ${c1x},${sy} ${c2x},${ty} ${tx},${ty}`;
  }, [
    handleMenuState,
    nodes,
    viewportX,
    viewportY,
    zoom,
    reactFlowWrapperRect,
  ]);

  const groupToolbarStatic = useMemo((): GroupToolbarStatic => {
    if (!canvasRect) return { visible: false };
    if (!nodes.some((n) => n.selected)) return { visible: false };

    const getNodeSize = (node: Node) => {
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
    };

    const selectedNodes = nodes.filter((node) => node.selected);
    const effectiveSelectedNodes = getEffectiveSelectedNodes(selectedNodes);
    const effectiveSelectedCount = effectiveSelectedNodes.length;
    const selectedGroups = effectiveSelectedNodes.filter(
      (n) => n.type === "groupNode",
    );
    const effectiveNonGroup = effectiveSelectedNodes.filter(
      (n) => n.type !== "groupNode",
    );
    const parentIds = new Set(
      effectiveNonGroup.map((n) => n.parentId).filter(Boolean),
    );
    const hasRootNonGroup = effectiveNonGroup.some((n) => !n.parentId);
    const isSingleGroupPartialSelection =
      effectiveNonGroup.length >= 2 &&
      parentIds.size === 1 &&
      !hasRootNonGroup &&
      selectedGroups.length === 0;

    const downloadExpanded = expandBatchCandidateNodes(nodes, selectedNodes);
    const downloadItems = extractDownloadItemsForBulk(downloadExpanded);
    const downloadCount = downloadItems.length;

    const canShowGroupButton =
      effectiveSelectedCount >= 2 && !isSingleGroupPartialSelection;
    const layoutTarget = resolveSelectionLayoutTarget(
      effectiveSelectedNodes,
      nodes,
    );
    const canShowLayoutButton =
      layoutTarget !== null && !isSingleGroupOnlySelection(effectiveSelectedNodes);
    const canShowDownloadButton =
      effectiveSelectedCount >= 2 && downloadCount >= 2;
    const toolbarVisible =
      canShowGroupButton || canShowLayoutButton || canShowDownloadButton;

    if (!toolbarVisible) return { visible: false };

    const bounds = effectiveSelectedNodes.reduce(
      (acc, node) => {
        const { width, height } = getNodeSize(node);
        if (node.type === "groupNode") {
          const left = node.position.x;
          const top = node.position.y;
          const right = left + width;
          const bottom = top + height;
          return {
            minX: Math.min(acc.minX, left),
            minY: Math.min(acc.minY, top),
            maxX: Math.max(acc.maxX, right),
            maxY: Math.max(acc.maxY, bottom),
          };
        }
        const abs = getNodeFlowAbsolutePosition(node, nodes);
        const left = abs.x;
        const top = abs.y;
        const right = left + width;
        const bottom = top + height;
        return {
          minX: Math.min(acc.minX, left),
          minY: Math.min(acc.minY, top),
          maxX: Math.max(acc.maxX, right),
          maxY: Math.max(acc.maxY, bottom),
        };
      },
      {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      },
    );

    const flowCenterX = (bounds.minX + bounds.maxX) / 2;
    const flowTopY = bounds.minY;

    const downloadDisabled = downloadCount === 0;
    const downloadTooltip = downloadDisabled
      ? t("viewport.noDownload")
      : t("viewport.downloadZip", { count: downloadCount });

    return {
      visible: true,
      flowCenterX,
      flowTopY,
      showGroupButton: canShowGroupButton,
      showLayoutButton: canShowLayoutButton,
      downloadCount,
      showDownloadButton: canShowDownloadButton,
      downloadDisabled,
      downloadTooltip,
    };
  }, [canvasRect, nodes, t]);

  const groupToolbar = useMemo((): FlowCanvasOverlaysProps["groupToolbar"] => {
    if (!groupToolbarStatic.visible) return groupToolbarStatic;
    if (!canvasRect) return { visible: false };

    const x =
      canvasRect.left + groupToolbarStatic.flowCenterX * zoom + viewportX;
    const y =
      canvasRect.top + groupToolbarStatic.flowTopY * zoom + viewportY - 10;

    return {
      visible: true,
      x,
      y,
      showGroupButton: groupToolbarStatic.showGroupButton,
      showLayoutButton: groupToolbarStatic.showLayoutButton,
      downloadCount: groupToolbarStatic.downloadCount,
      showDownloadButton: groupToolbarStatic.showDownloadButton,
      downloadDisabled: groupToolbarStatic.downloadDisabled,
      downloadTooltip: groupToolbarStatic.downloadTooltip,
    };
  }, [groupToolbarStatic, canvasRect, viewportX, viewportY, zoom]);

  /**
   * 多选节点"+"按钮的屏幕坐标（选区右边缘 + 垂直中心），
   * 至少 2 个有效选中节点时才显示。
   * 计算逻辑与 groupToolbarStatic 的 bounds 复用同一套 effectiveSelectedNodes。
   */
  const multiSelectHandlePosition =
    useMemo((): FlowCanvasOverlaysProps["multiSelectHandlePosition"] => {
      if (!canvasRect) return { visible: false };
      if (!nodes.some((n) => n.selected)) return { visible: false };

      const getNodeSize = (node: Node) => {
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
      };

      const selectedNodes = nodes.filter((n) => n.selected);
      const effectiveSelectedNodes = getEffectiveSelectedNodes(selectedNodes);

      if (effectiveSelectedNodes.length < 2) return { visible: false };

      const bounds = effectiveSelectedNodes.reduce(
        (acc, node) => {
          const { width, height } = getNodeSize(node);
          const abs =
            node.type === "groupNode"
              ? node.position
              : getNodeFlowAbsolutePosition(node, nodes);
          return {
            minX: Math.min(acc.minX, abs.x),
            minY: Math.min(acc.minY, abs.y),
            maxX: Math.max(acc.maxX, abs.x + width),
            maxY: Math.max(acc.maxY, abs.y + height),
          };
        },
        {
          minX: Number.POSITIVE_INFINITY,
          minY: Number.POSITIVE_INFINITY,
          maxX: Number.NEGATIVE_INFINITY,
          maxY: Number.NEGATIVE_INFINITY,
        },
      );

      const flowRightX = bounds.maxX;
      const flowCenterY = (bounds.minY + bounds.maxY) / 2;

      const screenX = canvasRect.left + flowRightX * zoom + viewportX;
      const screenY = canvasRect.top + flowCenterY * zoom + viewportY;

      return { visible: true, screenX, screenY };
    }, [canvasRect, nodes, viewportX, viewportY, zoom]);

  return (
    <>
      <FlowCanvasStage
        {...stageProps}
        quickAddPreviewPath={quickAddPreviewPath}
        multiSelectPreviewPaths={multiSelectPreviewPaths}
      />
      <FlowCanvasOverlays
        {...overlayProps}
        groupToolbar={groupToolbar}
        multiSelectHandlePosition={multiSelectHandlePosition}
        onMultiSelectHandlePointerDown={onMultiSelectHandlePointerDown}
      />
    </>
  );
}
