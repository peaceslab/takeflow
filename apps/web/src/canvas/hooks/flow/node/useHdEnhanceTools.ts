"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools, canvasKnown } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useState } from "react";
import { useReactFlow, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useCanvasGenerateTopazHd } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";

export const HD_ENHANCE_MODELS = [
  "Standard V2",
  "Low Resolution V2",
  "CGI",
  "High Fidelity V2",
  "Text Refine",
] as const;

export type HdEnhanceModel = (typeof HD_ENHANCE_MODELS)[number];
export type HdEnhanceResolution = "2K" | "4K";

export type HdEnhanceSubmitOptions = {
  model: HdEnhanceModel;
  resolution: HdEnhanceResolution;
  provider: string;
  onSubmitted?: () => void;
};

export type HdEnhanceToolsParams = {
  nodeId: string;
  projectId?: string;
  imageObjects: Array<{ url: string; assetId?: string }>;
  fitView: (opts: { nodes: Array<{ id: string }>; padding: number; duration: number }) => void;
  addNodeAfter: (
    nodeId: string,
    nodeType: "processedImageNode",
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nds: Node[]) => Node[]) => void;
  updateSingleNode: (nodeId: string, updater: (node: Node) => Node) => (nds: Node[]) => Node[];
};

async function loadImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => reject(new Error("无法读取原图尺寸"));
    img.src = url;
  });
}

function computeTargetSize(
  width: number,
  height: number,
  resolution: HdEnhanceResolution,
): { outputWidth: number; outputHeight: number } {
  const longEdge = resolution === "4K" ? 3840 : 2560;
  const currentLongEdge = Math.max(width, height);
  if (currentLongEdge <= 0) {
    return { outputWidth: longEdge, outputHeight: longEdge };
  }
  const scale = longEdge / currentLongEdge;
  return {
    outputWidth: Math.max(1, Math.round(width * scale)),
    outputHeight: Math.max(1, Math.round(height * scale)),
  };
}

export function useHdEnhanceTools({
  nodeId,
  projectId,
  imageObjects,
  fitView,
  addNodeAfter,
  setNodes,
  updateSingleNode,
}: HdEnhanceToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isHdLoading, setIsHdLoading] = useState(false);
  const { mutateAsync: generateTopazHd } = useCanvasGenerateTopazHd();
  const { getNodes, getEdges, setEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } = useFlowContext();

  const submitHdEnhance = useCallback(async (options: HdEnhanceSubmitOptions) => {
    const firstUrl = imageObjects[0]?.url;
    if (!firstUrl) {
      toast.error(tTools("toast.reverseNoImage"));
      return;
    }
    if (!options.provider) {
      toast.error(tTools("toast.needModel"));
      return;
    }
    const added = addNodeAfter(nodeId, "processedImageNode", {
      data: { name: tTools("names.hd"), status: "pending" },
    });
    if (!added) {
      toast.error(tTools("toast.noNode"));
      return;
    }
    const { nodeId: newNodeId } = added;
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
    setIsHdLoading(true);
    try {
      const dims = await loadImageDimensions(firstUrl).catch(() => ({
        width: options.resolution === "4K" ? 3840 : 2560,
        height: options.resolution === "4K" ? 2160 : 1440,
      }));
      const { outputWidth, outputHeight } = computeTargetSize(
        dims.width,
        dims.height,
        options.resolution,
      );
      const firstImageAssetId = imageObjects[0]?.assetId;
      const taskId = `local-${crypto.randomUUID()}`;
      bindGenerationTaskId({
        dispatchCommand,
        nodeId: newNodeId,
        taskId,
        setNodes,
        updateSingleNode,
      });
      await generateTopazHd({
        imageUrl: firstUrl,
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: newNodeId,
        provider: options.provider,
        inputAssetIds: firstImageAssetId ? [firstImageAssetId] : undefined,
        model: options.model,
        resolution: options.resolution,
        outputWidth,
        outputHeight,
        taskId,
      });
      toast.success(tTools("toast.hdCreated"));
      options.onSubmitted?.();
      setTimeout(() => {
        fitView({ nodes: [{ id: newNodeId }], padding: 0.2, duration: 300 });
      }, 100);
    } catch (error) {
      const errorMessage = canvasKnown(
        tTools,
        error instanceof Error ? error.message : "创建 HD 任务失败",
        [
          ["创建 HD 任务失败", "toast.hdCreateFailed"],
          ["无法读取原图尺寸", "toast.imageSize"],
        ],
      );
      toast.error(errorMessage);
      patchToolNodeData({
        dispatchCommand,
        projectId,
        nodeId: newNodeId,
        data: { status: "failed", error: errorMessage },
        setNodes,
        updateSingleNode,
      });
    } finally {
      setIsHdLoading(false);
    }
  }, [
    imageObjects,
    nodeId,
    addNodeAfter,
    setNodes,
    updateSingleNode,
    getNodes,
    getEdges,
    setEdges,
    flushCommands,
    dropPendingForCreatedNodes,
    dispatchCommand,
    fitView,
    projectId,
    generateTopazHd,
  tTools]);

  return { isHdLoading, submitHdEnhance };
}

