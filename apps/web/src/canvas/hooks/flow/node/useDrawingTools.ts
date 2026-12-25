"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Node } from "@xyflow/react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { createAsset } from "@canvas/lib/api/assets";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import type { NodeDrawingCanvasRef } from "@canvas/components/flow/NodeDrawingCanvas";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useReactFlow } from "@xyflow/react";
import {
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";

/** 等浏览器把 loading 画出来，再做会堵住主线程的导出。 */
function waitForNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

export type DrawingToolsParams = {
  nodeId: string;
  projectId?: string;
  sourceAssetIds: string[];
  addNodeAfter: (
    nodeId: string,
    nodeType: "processedImageNode",
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nds: Node[]) => Node[]) => void;
  updateSingleNode: (nodeId: string, updater: (node: Node) => Node) => (nds: Node[]) => Node[];
  /** 点击工具栏「画笔」进入绘制时调用（用于重置「底图已就绪」等 UI 状态） */
  onPenToolOpen?: () => void;
};

export function useDrawingTools({
  nodeId,
  projectId,
  sourceAssetIds,
  addNodeAfter,
  setNodes,
  updateSingleNode,
  onPenToolOpen,
}: DrawingToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [isSavingDrawing, setIsSavingDrawing] = useState(false);
  const savingDrawingRef = useRef(false);
  const drawingCanvasRef = useRef<NodeDrawingCanvasRef>(null);
  const { getNodes, getEdges, setEdges, getNodesBounds, fitBounds } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } = useFlowContext();

  const handlePenTool = useCallback(() => {
    onPenToolOpen?.();
    setIsDrawingMode(true);
    setTimeout(() => {
      const bounds = getNodesBounds([nodeId]);
      if (!bounds.width || !bounds.height) return;
      // fitView 会等全部节点测量完才执行；虚拟列表里未出现的节点会把放大一直卡住。
      // getNodesBounds 用绝对坐标，分组内节点也不会偏到组的相对位置。
      // fitBounds 的类型把 padding 标成 number，运行时同样接受带 px 的四边留白。
      void fitBounds(bounds, {
        duration: 300,
        padding: {
          top: "120px",
          right: "24px",
          bottom: "24px",
          left: "24px",
        } as unknown as number,
      });
    }, 0);
  }, [nodeId, getNodesBounds, fitBounds, onPenToolOpen]);

  const handleCloseDrawing = useCallback((
    clearCanvas: boolean = false,
    options?: { confirm?: boolean },
  ): boolean => {
    const shouldConfirm = clearCanvas && options?.confirm !== false;
    if (shouldConfirm && drawingCanvasRef.current?.hasDrawings()) {
      const discard = window.confirm(tTools("toast.drawDiscardConfirm"));
      if (!discard) return false;
    }
    if (clearCanvas) {
      drawingCanvasRef.current?.clear();
    }
    setIsDrawingMode(false);
    return true;
  }, [tTools]);

  const handleSaveDrawing = useCallback(
    async (clearCanvas: boolean = true) => {
      if (savingDrawingRef.current) return;
      savingDrawingRef.current = true;
      let newNodeId: string | null = null;
      try {
        flushSync(() => {
          setIsSavingDrawing(true);
        });
        await waitForNextPaint();
        const imageBlob = await drawingCanvasRef.current?.exportToImage();
        if (!imageBlob) {
          toast.error(tTools("toast.drawExportFailed"));
          return;
        }

        const fileName = `drawn_${Date.now()}.png`;

        const { url, headers, publicUrl } = await getOssUploadUrl(fileName, "image/png");

        newNodeId =
          addNodeAfter(nodeId, "processedImageNode", {
            data: { name: tTools("names.drawing"), status: "pending" },
          })?.nodeId ?? null;
        if (!newNodeId) {
          toast.error(tTools("toast.noResultNode"));
          return;
        }

        handleCloseDrawing(clearCanvas, { confirm: false });
        const flushed = await flushToolCreatedNodes({
        t: tTools,
          flushCommands,
          dropPendingForCreatedNodes,
          createdNodeIds: [newNodeId],
          getNodes,
          getEdges,
          setNodes,
          setEdges,
        });
        if (!flushed) return;

        const file = new File([imageBlob], fileName, { type: "image/png" });
        await uploadToOss(file, url, headers);

        let dimensions = { width: 0, height: 0 };
        try {
          dimensions = await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve({ width: img.width, height: img.height });
            img.src = publicUrl;
          });
        } catch (error) {
          console.warn("获取图片尺寸失败:", error);
        }

        const asset = await createAsset({
          file_name: fileName,
          oss_url: publicUrl,
          file_size: file.size,
          file_type: "image",
          project_id: projectId !== "new" ? projectId : undefined,
          width: dimensions.width,
          height: dimensions.height,
          source_node_type: "processedImageNode",
          input_asset_ids: sourceAssetIds.length > 0 ? sourceAssetIds : undefined,
        });

        const newResult = serializeMediaResult([{ url: publicUrl, assetId: asset.id }]);
        patchToolNodeData({
          dispatchCommand,
          projectId,
          nodeId: newNodeId,
          data: { result: newResult, status: "completed" },
          setNodes,
          updateSingleNode,
        });

        if (newNodeId) {
          const targetNodeId = newNodeId;
          setTimeout(() => {
            const bounds = getNodesBounds([targetNodeId]);
            if (!bounds.width || !bounds.height) return;
            void fitBounds(bounds, { padding: 0.2, duration: 300 });
          }, 100);
        }

        toast.success(tTools("toast.drawSaved"));
      } catch (error) {
        console.error("保存画笔结果失败:", error);
        const errorMessage = error instanceof Error ? error.message : tTools("toast.saveFailedRetry");

        if (newNodeId) {
          patchToolNodeData({
            dispatchCommand,
            projectId,
            nodeId: newNodeId,
            data: { status: "failed", error: errorMessage },
            setNodes,
            updateSingleNode,
          });
        }

        toast.error(errorMessage);
      } finally {
        savingDrawingRef.current = false;
        setIsSavingDrawing(false);
      }
    },
    [
      nodeId,
      handleCloseDrawing,
      setNodes,
      addNodeAfter,
      getNodesBounds,
      fitBounds,
      updateSingleNode,
      projectId,
      sourceAssetIds,
      flushCommands,
      dropPendingForCreatedNodes,
      dispatchCommand,
      getNodes,
      getEdges,
      setEdges,
    tTools],
  );

  return {
    isDrawingMode,
    isSavingDrawing,
    setIsDrawingMode,
    drawingCanvasRef,
    handlePenTool,
    handleCloseDrawing,
    handleSaveDrawing,
  };
}

