"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools, canvasKnown } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useReactFlow, useStoreApi, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateImage } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { getOssUploadUrl, uploadToOss, getImageProxyUrl } from "@canvas/lib/api/oss";
import {
  clampExpandFrameKeepingAspect,
  composeExpandCanvas,
  frameForAspectPreset,
  mapExpandAspectToProvider,
  type ExpandAspectPreset,
  type ExpandFrameRect,
} from "@canvas/lib/flow/composeExpandCanvas";
import { EXPAND_IMAGE_PROMPT } from "@canvas/lib/flow/expandImagePrompt";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";

/** 进入扩图目标缩放：与 ZoomControls「重置画布」同档（滑块中间约 47%） */
const EXPAND_ENTRY_ZOOM = 1;
/** setViewport 为即时；略延迟开 pan 锁，给 rAF 居中留一帧 */
const EXPAND_LOCK_DELAY_MS = 50;
/** 读图超时：提前 acquire 期间无工具栏，必须可失败释放 */
const EXPAND_LOAD_SIZE_TIMEOUT_MS = 15_000;

function aspectPresetToRatio(
  aspect: ExpandAspectPreset,
  naturalW: number,
  naturalH: number,
): number {
  if (aspect === "original") {
    return naturalW / Math.max(1, naturalH);
  }
  const [w, h] = aspect.split(":").map(Number);
  if (!w || !h) return naturalW / Math.max(1, naturalH);
  return w / h;
}

export type ExpandResolution = "1K" | "2K" | "4K";
export type ExpandImageCount = 1 | 2 | 3 | 4;

export type ExpandToolsParams = {
  nodeId: string;
  projectId?: string;
  imageObjects: Array<{ url: string; assetId?: string }>;
  /** 原图节点上已选的图片模型。没有时用第一个已启用模型。 */
  preferredProvider?: string;
  addNodeAfter: (
    nodeId: string,
    nodeType: "processedImageNode",
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nds: Node[]) => Node[]) => void;
  updateSingleNode: (nodeId: string, updater: (node: Node) => Node) => (nds: Node[]) => Node[];
};

async function loadNaturalSize(
  url: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      img.src = "";
      reject(new Error("读取原图超时"));
    }, EXPAND_LOAD_SIZE_TIMEOUT_MS);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("无法读取原图尺寸"));
    };
    img.src = url;
  });
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = url;
  });
}

async function loadImageForCompose(url: string): Promise<HTMLImageElement> {
  try {
    return await loadImageElement(url);
  } catch {
    return loadImageElement(getImageProxyUrl(url));
  }
}

export function useExpandTools({
  nodeId,
  projectId,
  imageObjects,
  preferredProvider,
  addNodeAfter,
  setNodes,
  updateSingleNode,
}: ExpandToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isExpandMode, setIsExpandMode] = useState(false);
  const [expandImageUrl, setExpandImageUrl] = useState("");
  const [frame, setFrameState] = useState<ExpandFrameRect>({
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  const [aspect, setAspectState] = useState<ExpandAspectPreset>("original");
  const [chosenResolution, setResolution] = useState<ExpandResolution>("2K");
  const [imageCount, setImageCount] = useState<ExpandImageCount>(1);
  const [chosenProvider, setProviderId] = useState(preferredProvider ?? "");
  const [isExpandSubmitting, setIsExpandSubmitting] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const submitLockRef = useRef(false);
  /** 已 acquire 但尚未由 isExpandMode effect 接管时，卸载必须 release，避免永久锁选中 */
  const expandHoldRef = useRef(false);
  const enterGenerationRef = useRef(0);
  const { mutateAsync: generateImage } = useCanvasGenerateImage();
  const { getInternalNode, setViewport, getNodes, getEdges, setEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } = useFlowContext();
  const storeApi = useStoreApi();
  const { providers, isLoading: providersLoading } =
    useProvidersByType("image");

  const providerId = providers.find(item => item.id === chosenProvider)?.id
    ?? providers.find(item => item.id === preferredProvider)?.id
    ?? providers[0]?.id ?? "";

  const supported = providers.find(item => item.id === providerId)?.supportedImageResolutions;
  const resolution = supported?.length && !supported.includes(chosenResolution)
    ? supported.find((item): item is ExpandResolution => item === "2K" || item === "1K" || item === "4K") ?? chosenResolution
    : chosenResolution;

  const activeExpandNodeId = useFlowExpandInteractionStore((s) => s.expandNodeId);
  const acquireExpand = useFlowExpandInteractionStore((s) => s.acquire);
  const enablePanLock = useFlowExpandInteractionStore((s) => s.enablePanLock);
  const releaseExpand = useFlowExpandInteractionStore((s) => s.release);
  const beginSubmit = useFlowExpandInteractionStore((s) => s.beginSubmit);
  const endSubmit = useFlowExpandInteractionStore((s) => s.endSubmit);

  const releaseExpandHold = useCallback(() => {
    if (!expandHoldRef.current) return;
    expandHoldRef.current = false;
    releaseExpand(nodeId);
  }, [nodeId, releaseExpand]);

  /**
   * 居中并固定到 zoom=1（与重置画布同档）。
   * 直接 setViewport；duration:0 避免扩图重渲染打断动画。
   */
  const centerNodeInViewport = useCallback(() => {
    const internal = getInternalNode(nodeId);
    if (!internal) return false;
    const { width: paneW, height: paneH } = storeApi.getState();
    if (!(paneW > 0 && paneH > 0)) return false;
    const w = internal.measured.width ?? 0;
    const h = internal.measured.height ?? 0;
    const { x, y } = internal.internals.positionAbsolute;
    const zoom = EXPAND_ENTRY_ZOOM;
    const cx = x + w / 2;
    const cy = y + h / 2;
    void setViewport(
      {
        x: paneW / 2 - cx * zoom,
        y: paneH / 2 - cy * zoom,
        zoom,
      },
      { duration: 0 },
    );
    return true;
  }, [getInternalNode, nodeId, setViewport, storeApi]);

  const resetExpandLocalState = useCallback(() => {
    setIsExpandMode(false);
    setExpandImageUrl("");
    setNaturalSize(null);
  }, []);

  // 组件卸载时释放提前 acquire（读图阶段 isExpandMode 仍为 false）
  useEffect(() => {
    return () => {
      if (expandHoldRef.current) {
        expandHoldRef.current = false;
        releaseExpand(nodeId);
      }
    };
  }, [nodeId, releaseExpand]);

  useEffect(() => {
    if (!isExpandMode) return;
    // handleExpandTool owns the lock from image loading through editing.
    const timer = window.setTimeout(() => {
      enablePanLock(nodeId);
    }, EXPAND_LOCK_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      expandHoldRef.current = false;
      releaseExpand(nodeId);
    };
  }, [enablePanLock, isExpandMode, nodeId, releaseExpand]);

  // 与锁生命周期解耦：仅负责进入时收敛到 zoom=1
  useEffect(() => {
    if (!isExpandMode) return;
    const raf = window.requestAnimationFrame(() => {
      centerNodeInViewport();
    });
    const retry = window.setTimeout(() => {
      centerNodeInViewport();
    }, 50);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(retry);
    };
  }, [centerNodeInViewport, isExpandMode]);

  // 其他节点抢占扩图权时，本地退出（提交中不会被抢占）
  if (isExpandMode && activeExpandNodeId && activeExpandNodeId !== nodeId) {
    resetExpandLocalState();
  }

  const setFrame = useCallback(
    (next: ExpandFrameRect) => {
      if (!naturalSize) {
        setFrameState(next);
        return;
      }
      const ratio = aspectPresetToRatio(
        aspect,
        naturalSize.width,
        naturalSize.height,
      );
      setFrameState(
        clampExpandFrameKeepingAspect(
          next,
          naturalSize.width,
          naturalSize.height,
          ratio,
        ),
      );
    },
    [aspect, naturalSize],
  );

  const setAspect = useCallback(
    (next: ExpandAspectPreset) => {
      setAspectState(next);
      if (!naturalSize) return;
      setFrameState(
        frameForAspectPreset(next, naturalSize.width, naturalSize.height),
      );
    },
    [naturalSize],
  );

  const handleExpandTool = useCallback(async () => {
    const firstUrl = imageObjects[0]?.url;
    if (!firstUrl) {
      toast.error(tTools("toast.reverseNoImage"));
      return;
    }

    // 同步占用：在 await 读图前就挡住选中变更（避免首帧竞态）
    if (!acquireExpand(nodeId)) {
      toast.error(tTools("toast.expandBusy"));
      return;
    }
    expandHoldRef.current = true;
    // 读图阶段也锁平移，降低虚拟化卸载导致锁泄漏的概率
    enablePanLock(nodeId);

    const generation = ++enterGenerationRef.current;
    setExpandImageUrl(firstUrl);
    setAspectState("original");
    setResolution("2K");
    setImageCount(1);

    try {
      const dims = await loadNaturalSize(firstUrl);
      if (generation !== enterGenerationRef.current || !expandHoldRef.current) {
        return;
      }
      if (useFlowExpandInteractionStore.getState().expandNodeId !== nodeId) {
        releaseExpandHold();
        resetExpandLocalState();
        return;
      }
      if (!(dims.width > 0 && dims.height > 0)) {
        toast.error(tTools("toast.imageSize"));
        setExpandImageUrl("");
        setNaturalSize(null);
        releaseExpandHold();
        return;
      }
      setNaturalSize(dims);
      setFrameState(frameForAspectPreset("original", dims.width, dims.height));
      // 居中在 isExpandMode effect 中执行；pan 锁由 mode effect 延迟打开
      setIsExpandMode(true);
    } catch (error) {
      if (generation !== enterGenerationRef.current) return;
      const message = canvasKnown(
        tTools,
        error instanceof Error ? error.message : "无法读取原图尺寸",
        [
          ["读取原图超时", "toast.imageReadTimeout"],
          ["无法读取原图尺寸", "toast.imageSize"],
          ["图片加载失败", "toast.imageLoadFailed"],
        ],
      );
      toast.error(message);
      releaseExpandHold();
      resetExpandLocalState();
    }
  }, [
    acquireExpand,
    enablePanLock,
    imageObjects,
    nodeId,
    releaseExpandHold,
    resetExpandLocalState,
  tTools]);

  const handleCloseExpand = useCallback(() => {
    if (isExpandSubmitting || submitLockRef.current) return;
    enterGenerationRef.current += 1;
    resetExpandLocalState();
  }, [isExpandSubmitting, resetExpandLocalState]);

  const submitExpand = useCallback(async () => {
    if (submitLockRef.current || isExpandSubmitting) return;

    const firstUrl = imageObjects[0]?.url ?? expandImageUrl;
    if (!firstUrl) {
      toast.error(tTools("toast.reverseNoImage"));
      return;
    }
    if (
      !naturalSize ||
      !(naturalSize.width > 0 && naturalSize.height > 0)
    ) {
      toast.error(tTools("toast.imageNotReady"));
      return;
    }

    if (providersLoading) {
      toast.error(tTools("toast.modelLoading"));
      return;
    }
    if (!providerId) {
      toast.error(tTools("toast.needModel"));
      return;
    }

    if (!beginSubmit(nodeId)) {
      toast.error(tTools("toast.expandBadState"));
      return;
    }

    submitLockRef.current = true;
    setIsExpandSubmitting(true);

    let createdNodeId: string | undefined;

    try {
      // Spec：合成 / 上传失败不建下游节点
      const image = await loadImageForCompose(firstUrl);
      const naturalW = image.naturalWidth || image.width;
      const naturalH = image.naturalHeight || image.height;
      if (!(naturalW > 0 && naturalH > 0)) {
        throw new Error(tTools("toast.imageSize"));
      }

      const ratio = aspectPresetToRatio(aspect, naturalW, naturalH);
      const safeFrame = clampExpandFrameKeepingAspect(
        frame,
        naturalW,
        naturalH,
        ratio,
      );
      const blob = await composeExpandCanvas({ image, frame: safeFrame });
      const fileName = `expand_${Date.now()}.png`;
      const { url, headers, publicUrl } = await getOssUploadUrl(
        fileName,
        "image/png",
      );
      const file = new File([blob], fileName, { type: "image/png" });
      await uploadToOss(file, url, headers);

      const added = addNodeAfter(nodeId, "processedImageNode", {
        data: { name: tTools("names.expand"), status: "pending" },
      });
      if (!added) {
        toast.error(tTools("toast.noNode"));
        return;
      }

      const { nodeId: newNodeId } = added;
      createdNodeId = newNodeId;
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

      try {
        const firstImageAssetId = imageObjects[0]?.assetId;
        const taskId = `local-${crypto.randomUUID()}`;
        bindGenerationTaskId({
          dispatchCommand,
          nodeId: newNodeId,
          taskId,
          setNodes,
          updateSingleNode,
        });
        await generateImage({
          provider: providerId,
          mode: "image-to-image",
          prompt: EXPAND_IMAGE_PROMPT,
          inputImages: [publicUrl],
          inputAssetIds: firstImageAssetId ? [firstImageAssetId] : undefined,
          aspectRatio: mapExpandAspectToProvider(aspect, naturalW, naturalH),
          resolution,
          imageCount,
          projectId: projectId !== "new" ? projectId : undefined,
          nodeId: newNodeId,
          taskId,
        });

        toast.success(tTools("toast.expandCreated"));
        resetExpandLocalState();
      } catch (genError) {
        // Spec：仅生成失败时下游节点失败态
        const errorMessage = canvasKnown(
          tTools,
          genError instanceof Error ? genError.message : "创建扩图任务失败",
          [["创建扩图任务失败", "toast.expandCreateFailed"]],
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
      }
    } catch (error) {
      const errorMessage = canvasKnown(
        tTools,
        error instanceof Error ? error.message : "创建扩图任务失败",
        [
          ["创建扩图任务失败", "toast.expandCreateFailed"],
          ["无法创建画布", "toast.composeNoCanvas"],
          ["合成失败", "toast.composeFailed"],
          ["无法读取原图尺寸", "toast.imageSize"],
          ["图片加载失败", "toast.imageLoadFailed"],
          ["读取原图超时", "toast.imageReadTimeout"],
        ],
      );
      toast.error(errorMessage);
      // 合成/上传阶段失败：不应留下下游节点（createdNodeId 尚未赋值）
      if (createdNodeId) {
        patchToolNodeData({
          dispatchCommand,
          projectId,
          nodeId: createdNodeId,
          data: { status: "failed", error: errorMessage },
          setNodes,
          updateSingleNode,
        });
      }
    } finally {
      endSubmit(nodeId);
      submitLockRef.current = false;
      setIsExpandSubmitting(false);
    }
  }, [
    addNodeAfter,
    aspect,
    beginSubmit,
    endSubmit,
    expandImageUrl,
    frame,
    generateImage,
    imageCount,
    imageObjects,
    isExpandSubmitting,
    naturalSize,
    nodeId,
    projectId,
    providerId,
    providersLoading,
    resetExpandLocalState,
    resolution,
    setNodes,
    updateSingleNode,
    dispatchCommand,
    flushCommands,
    dropPendingForCreatedNodes,
    getNodes,
    getEdges,
    setEdges,
  tTools]);

  return {
    isExpandMode,
    /** 本节点已占用扩图权（含读图 hold），用于隐藏 NodeToolbar / 互斥入口 */
    isExpandBusy: isExpandMode || activeExpandNodeId === nodeId,
    expandImageUrl,
    frame,
    aspect,
    resolution,
    imageCount,
    providerId,
    setProviderId,
    isExpandSubmitting,
    naturalSize,
    handleExpandTool,
    handleCloseExpand,
    setAspect,
    setResolution,
    setImageCount,
    setFrame,
    submitExpand,
  };
}
