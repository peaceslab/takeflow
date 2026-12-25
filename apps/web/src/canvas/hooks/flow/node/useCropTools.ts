"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useRef, useState } from "react";
import type { Node } from "@xyflow/react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { getOssUploadUrl, uploadToOss, getImageProxyUrl } from "@canvas/lib/api/oss";
import { createAsset } from "@canvas/lib/api/assets";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import { generateNodeId } from "@canvas/lib/id";
import { NODE_DEFAULT_HEIGHT } from "@canvas/lib/flow/constants";
import type { CanvasCommandCause } from "@canvas/lib/flow/flowCanvasCommands";
import { calculateNodeDimensionsByAspectRatio } from "@canvas/lib/flow/node-utils";
import type { ImageCropperRef } from "@canvas/components/flow/ImageCropper";
import {
  DEFAULT_GRID_CROP_MODE,
  canApplyGridSplit,
  gridCellCount,
  normalizeGridCropMode,
  type GridCropMode,
} from "@canvas/components/flow/GridCropToolbar";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useReactFlow } from "@xyflow/react";
import {
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";

export type CropToolsParams = {
  nodeId: string;
  imageUrls: string[];
  sourceAssetIds: string[];
  projectId?: string;
  NODE_DEFAULT_WIDTH: number;

  fitView: (opts: { nodes: Array<{ id: string }>; padding: number; duration: number }) => void;
  nodes: Node[];
  addNode: (
    nodeType: "processedImageNode",
    position: { x: number; y: number },
    options: { id: string; width: number; height: number; data: Record<string, unknown> },
    cause?: CanvasCommandCause,
  ) => void;
  addNodeAfter: (
    nodeId: string,
    nodeType: "processedImageNode",
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nds: Node[]) => Node[]) => void;
  updateSingleNode: (nodeId: string, updater: (node: Node) => Node) => (nds: Node[]) => Node[];
};

export function useCropTools({
  nodeId,
  imageUrls,
  sourceAssetIds,
  projectId,
  NODE_DEFAULT_WIDTH,
  fitView,
  nodes,
  addNode,
  addNodeAfter,
  setNodes,
  updateSingleNode,
}: CropToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { getNodes, getEdges, setEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } = useFlowContext();
  const [isCropMode, setIsCropMode] = useState(false);
  const [cropImageUrl, setCropImageUrl] = useState<string>("");
  const [isCropProcessing, setIsCropProcessing] = useState(false);
  const cropCanvasRef = useRef<ImageCropperRef>(null);

  const [isGridCropMode, setIsGridCropMode] = useState(false);
  const [gridCropImageUrl, setGridCropImageUrl] = useState<string>("");
  const [gridCropMode, setGridCropMode] = useState<GridCropMode>(DEFAULT_GRID_CROP_MODE);
  const [gridCropReady, setGridCropReady] = useState(false);
  const [gridCropSelected, setGridCropSelected] = useState<number[]>([]);
  const [isGridCropProcessing, setIsGridCropProcessing] = useState(false);
  const gridCropSavingRef = useRef(false);

  const handleCropTool = useCallback(() => {
    if (imageUrls.length > 0) {
      setCropImageUrl(imageUrls[0]);
      setIsCropMode(true);
      setTimeout(() => {
        fitView({ nodes: [{ id: nodeId }], padding: 0.4, duration: 300 });
      }, 0);
    } else {
      toast.error(tTools("toast.noImageToCrop"));
    }
  }, [imageUrls, nodeId, fitView, tTools]);

  const handleCloseCrop = useCallback(() => {
    if (!isCropProcessing) {
      setIsCropMode(false);
      setCropImageUrl("");
    }
  }, [isCropProcessing]);

  const handleSaveCrop = useCallback(async () => {
    let newNodeId: string | null = null;
    try {
      setIsCropProcessing(true);
      const blob = await cropCanvasRef.current?.getCroppedBlob();
      if (!blob) {
        toast.error(tTools("toast.cropFailed"));
        setIsCropProcessing(false);
        return;
      }

      setIsCropMode(false);
      setCropImageUrl("");

      const fileName = `cropped_${Date.now()}.png`;
      const { url, headers, publicUrl } = await getOssUploadUrl(fileName, "image/png");

      newNodeId =
        addNodeAfter(nodeId, "processedImageNode", {
          data: { name: tTools("names.crop"), status: "pending" },
        })?.nodeId ?? null;
      if (!newNodeId) {
        toast.error(tTools("toast.noResultNode"));
        return;
      }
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

      const file = new File([blob], fileName, { type: "image/png" });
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
          fitView({ nodes: [{ id: targetNodeId }], padding: 0.2, duration: 300 });
        }, 100);
      }

      toast.success(tTools("toast.cropSaved"));
    } catch (error) {
      console.error("保存裁剪结果失败:", error);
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
      setIsCropProcessing(false);
    }
  }, [nodeId, addNodeAfter, setNodes, fitView, updateSingleNode, projectId, sourceAssetIds, flushCommands, dropPendingForCreatedNodes, dispatchCommand, getEdges, getNodes, setEdges, tTools]);

  const handleGridCropTool = useCallback(() => {
    if (imageUrls.length > 0) {
      setGridCropImageUrl(imageUrls[0]);
      setGridCropMode(DEFAULT_GRID_CROP_MODE);
      setGridCropReady(false);
      setGridCropSelected([]);
      setIsGridCropMode(true);
      setTimeout(() => {
        fitView({ nodes: [{ id: nodeId }], padding: 0.4, duration: 300 });
      }, 0);
    } else {
      toast.error(tTools("toast.noImageToCrop"));
    }
  }, [imageUrls, nodeId, fitView, tTools]);

  const handleCloseGridCrop = useCallback(() => {
    if (!isGridCropProcessing) {
      setIsGridCropMode(false);
      setGridCropImageUrl("");
      setGridCropReady(false);
      setGridCropSelected([]);
    }
  }, [isGridCropProcessing]);

  const handleGridCropModeChange = useCallback((nextMode: GridCropMode) => {
    setGridCropMode(normalizeGridCropMode(nextMode));
    setGridCropSelected([]);
  }, []);

  const handleGridCropModeConfirm = useCallback((nextMode: GridCropMode) => {
    const normalized = normalizeGridCropMode(nextMode);
    if (!canApplyGridSplit(normalized)) return;
    setGridCropMode(normalized);
    setGridCropReady(true);
    setGridCropSelected([]);
  }, []);

  const handleGridCropSelectAll = useCallback(() => {
    const total = gridCellCount(gridCropMode);
    setGridCropSelected((current) =>
      current.length === total ? [] : Array.from({ length: total }, (_, index) => index),
    );
  }, [gridCropMode]);

  const splitImageIntoGrid = useCallback(
    async (
      imageUrl: string,
      mode: GridCropMode,
      selectedIndices: number[],
    ): Promise<Array<{ blob: Blob; width: number; height: number; index: number }>> => {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = getImageProxyUrl(imageUrl);

        img.onload = () => {
          const { cols } = normalizeGridCropMode(mode);
          const cellWidth = img.width / cols;
          const cellHeight = img.height / normalizeGridCropMode(mode).rows;
          const totalCells = selectedIndices.length;
          const results: ({ blob: Blob; width: number; height: number; index: number } | null)[] =
            new Array(totalCells).fill(null);
          let completedCount = 0;

          selectedIndices.forEach((index, resultIndex) => {
            const row = Math.floor(index / cols);
            const col = index % cols;
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error(tTools("toast.cropNoCanvas")));
              return;
            }
            canvas.width = cellWidth;
            canvas.height = cellHeight;

            ctx.drawImage(
              img,
              col * cellWidth,
              row * cellHeight,
              cellWidth,
              cellHeight,
              0,
              0,
              cellWidth,
              cellHeight,
            );

            canvas.toBlob(
              (blob) => {
                if (blob) {
                  results[resultIndex] = {
                    blob,
                    width: cellWidth,
                    height: cellHeight,
                    index,
                  };
                  completedCount++;
                  if (completedCount === totalCells) {
                    resolve(
                      results.filter(
                        (
                          r,
                        ): r is { blob: Blob; width: number; height: number; index: number } =>
                          r !== null,
                      ),
                    );
                  }
                } else {
                  reject(new Error(tTools("toast.cropNoImage")));
                }
              },
              "image/png",
              0.95,
            );
          });
        };

        img.onerror = () => reject(new Error(tTools("toast.imageLoadFailed")));
      });
    },
    [tTools],
  );

  const handleSaveGridCrop = useCallback(async () => {
    if (gridCropSavingRef.current) return;
    gridCropSavingRef.current = true;
    let newNodeIds: Array<string | null> = [];
    const splitMode = normalizeGridCropMode(gridCropMode);
    const selectedIndices = gridCropSelected
      .filter((index) => index >= 0 && index < gridCellCount(splitMode))
      .toSorted((a, b) => a - b);
    try {
      setIsGridCropProcessing(true);

      if (!canApplyGridSplit(splitMode)) {
        toast.error(tTools("toast.cropNeedSelection"));
        return;
      }

      if (!gridCropImageUrl) {
        toast.error(tTools("toast.noImageToCrop"));
        setIsGridCropProcessing(false);
        return;
      }

      if (selectedIndices.length === 0) {
        toast.error(tTools("toast.cropNeedSelection"));
        setIsGridCropProcessing(false);
        return;
      }

      const gridResults = await splitImageIntoGrid(
        gridCropImageUrl,
        splitMode,
        selectedIndices,
      );
      const totalCells = selectedIndices.length;

      setIsGridCropMode(false);
      setGridCropImageUrl("");
      setGridCropReady(false);
      setGridCropSelected([]);

      const currentNode = nodes.find((n) => n.id === nodeId);
      const baseTimestamp = Date.now();

      const firstSlice = gridResults[0];
      const sliceAspectRatio = firstSlice.width / firstSlice.height;
      const { width: baseNodeWidth, height: baseNodeHeight } = calculateNodeDimensionsByAspectRatio(
        sliceAspectRatio,
        NODE_DEFAULT_HEIGHT,
      );

      const NODE_SPACING_X = baseNodeWidth + 80;
      const NODE_SPACING_Y = baseNodeHeight + 80;

      const uploadPromises = gridResults.map(async (result, index) => {
        const { blob } = result;
        const fileName = `grid_crop_${baseTimestamp}_${index + 1}.png`;

        const { url, headers, publicUrl } = await getOssUploadUrl(fileName, "image/png");

        const row = Math.floor(result.index / splitMode.cols);
        const col = result.index % splitMode.cols;

        const nodeWidth = baseNodeWidth;
        const nodeHeight = baseNodeHeight;

        const newNodeId = generateNodeId();

        const newNodePosition = {
          x: (currentNode?.position?.x || 0) + ((currentNode?.width || NODE_DEFAULT_WIDTH) as number) + 100 + col * NODE_SPACING_X,
          y: (currentNode?.position?.y || 0) + row * NODE_SPACING_Y,
        };

        addNode("processedImageNode", newNodePosition, {
          id: newNodeId,
          width: Math.round(nodeWidth),
          height: Math.round(nodeHeight),
          data: { name: tTools("names.slice", { index: index + 1 }), status: "pending" },
        }, "tool");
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
        if (!flushed) return null;

        const file = new File([blob], fileName, { type: "image/png" });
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
          data: {
            result: newResult,
            status: "completed",
            lastResizedImageUrl: publicUrl,
          },
          setNodes,
          updateSingleNode,
        });

        return newNodeId;
      });

      newNodeIds = await Promise.all(uploadPromises);

      const targetNodeId = newNodeIds.find((id): id is string => Boolean(id));
      if (targetNodeId) {
        setTimeout(() => {
          fitView({ nodes: [{ id: targetNodeId }], padding: 0.2, duration: 300 });
        }, 100);
      }

      toast.success(tTools("toast.cropSlices", { count: totalCells }));
    } catch (error) {
      console.error("保存切分结果失败:", error);
      const errorMessage = error instanceof Error ? error.message : tTools("toast.saveFailedRetry");
      newNodeIds.forEach((newNodeId) => {
        if (!newNodeId) return;
        patchToolNodeData({
          dispatchCommand,
          projectId,
          nodeId: newNodeId,
          data: { status: "failed", error: errorMessage },
          setNodes,
          updateSingleNode,
        });
      });
      toast.error(errorMessage);
    } finally {
      gridCropSavingRef.current = false;
      setIsGridCropProcessing(false);
    }
  }, [
    gridCropImageUrl,
    gridCropMode,
    gridCropSelected,
    nodeId,
    nodes,
    NODE_DEFAULT_WIDTH,
    addNode,
    setNodes,
    fitView,
    updateSingleNode,
    splitImageIntoGrid,
    projectId,
    sourceAssetIds,
    dispatchCommand,
    flushCommands,
    dropPendingForCreatedNodes,
    getNodes,
    getEdges,
    setEdges,
  tTools]);

  return {
    // crop
    isCropMode,
    setIsCropMode,
    cropImageUrl,
    setCropImageUrl,
    isCropProcessing,
    cropCanvasRef,
    handleCropTool,
    handleCloseCrop,
    handleSaveCrop,
    // grid crop
    isGridCropMode,
    setIsGridCropMode,
    gridCropImageUrl,
    setGridCropImageUrl,
    gridCropMode,
    setGridCropMode: handleGridCropModeChange,
    confirmGridCropMode: handleGridCropModeConfirm,
    gridCropReady,
    gridCropSelected,
    setGridCropSelected,
    isGridCropProcessing,
    handleGridCropTool,
    handleCloseGridCrop,
    handleGridCropSelectAll,
    handleSaveGridCrop,
  };
}

