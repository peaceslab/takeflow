"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow, useStoreApi, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useCanvasVideoEnhance } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import type { PricingRule } from "@canvas/lib/api/credits";
import { estimateCreditsCents } from "@canvas/lib/creditsPricing";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import type { NodeType } from "@canvas/lib/flow/constants";
import {
  DEFAULT_VIDEO_ENHANCE_DRAFT,
  VIDEO_ENHANCE_RESULT_NODE_TYPE,
  applyVideoEnhanceFpsProbeFailure,
  buildVideoEnhanceSubmitBody,
  createVideoEnhanceResultNodeData,
  resolveVideoEnhanceCoefficientForDraft,
  resolveVideoEnhanceSubmitFailure,
  resolveVideoEnhanceSubmitBlockReason,
  type VideoEnhanceDraft,
  type VideoEnhanceFpsProbeStatus,
  type VideoEnhanceSourceInfo,
} from "@canvas/lib/flow/videoEnhance";
import {
  peekVideoFpsCache,
  probeVideoUrlFps,
  type ProbeVideoFpsOptions,
  type VideoFpsInputFactory,
} from "@canvas/lib/media/probeVideoFpsMediabunny";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";

export const VIDEO_ENHANCE_PROVIDER_ID = "volcengine-mediakit";
export const VIDEO_ENHANCE_GENERATION_MODE = "video-enhance";

export type { VideoEnhanceFpsProbeStatus };

export interface VideoEnhanceVideoObject {
  url: string;
  assetId?: string;
  duration?: number;
}

export interface UseVideoEnhanceToolsParams {
  nodeId: string;
  nodeName: string;
  projectId?: string;
  videoObjects: VideoEnhanceVideoObject[];
  addNodeAfter: (
    nodeId: string,
    nodeType: NodeType,
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  setEdges: (updater: (edges: Edge[]) => Edge[]) => void;
  updateSingleNode: (
    nodeId: string,
    updater: (node: Node) => Node,
  ) => (nodes: Node[]) => Node[];
  getSourceMediaSize?: () => { width: number; height: number } | null;
}

export type ProbeVideoEnhanceFpsFn = (
  url: string,
  createInputOrOptions?: VideoFpsInputFactory | ProbeVideoFpsOptions,
) => Promise<number | null>;

export async function probeVideoEnhanceSourceFps(
  url: string,
  deps: {
    getAccessibleUrl?: (url: string) => Promise<string>;
    probeFps?: ProbeVideoEnhanceFpsFn;
  } = {},
): Promise<number | null> {
  const cached = peekVideoFpsCache(url);
  if (cached !== null) return cached;

  const getAccessibleUrl = deps.getAccessibleUrl ?? getOssAccessibleUrl;
  const probeFps = deps.probeFps ?? probeVideoUrlFps;

  let accessibleUrl = url;
  try {
    accessibleUrl = (await getAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }

  return probeFps(accessibleUrl, { cacheKey: url });
}

export function estimateVideoEnhanceTaskCreditsCents(params: {
  draft: VideoEnhanceDraft;
  source: VideoEnhanceSourceInfo;
  pricingRules: PricingRule[] | undefined;
  pricingPending: boolean;
  pricingError: boolean;
}): number | null {
  if (params.pricingPending || params.pricingError || !params.pricingRules?.length) {
    return null;
  }
  const hasEnhanceRule = params.pricingRules.some(
    (item) =>
      item.generationMode === VIDEO_ENHANCE_GENERATION_MODE &&
      item.unitType === "per_video_enhance",
  );
  if (!hasEnhanceRule) return null;
  if (!(params.source.duration > 0)) return null;
  const coefficient = resolveVideoEnhanceCoefficientForDraft(params.draft, params.source);
  if (coefficient === null) return null;
  return estimateCreditsCents({
    pricingRules: params.pricingRules,
    providers: undefined,
    providerId: VIDEO_ENHANCE_PROVIDER_ID,
    generationMode: VIDEO_ENHANCE_GENERATION_MODE,
    resolution: "default",
    duration: params.source.duration,
    videoEnhanceCoefficient: coefficient,
  });
}

/**
 * 视频节点画质增强的本地编辑生命周期与任务提交。
 * 草稿只存在于内存，不进 Flow autosave；只有任务参数与下游节点进入持久化链路。
 */
export function useVideoEnhanceTools({
  nodeId,
  nodeName,
  projectId,
  videoObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
  getSourceMediaSize,
}: UseVideoEnhanceToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isVideoEnhanceMode, setIsVideoEnhanceMode] = useState(false);
  const [draft, setDraft] = useState<VideoEnhanceDraft>(DEFAULT_VIDEO_ENHANCE_DRAFT);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sourceFps, setSourceFps] = useState<number | null>(null);
  const [fpsProbeStatus, setFpsProbeStatus] =
    useState<VideoEnhanceFpsProbeStatus>("idle");
  const [sourceSize, setSourceSize] = useState({ width: 0, height: 0 });
  const submitLockRef = useRef(false);
  const sourceIdentityRef = useRef<{ url: string; assetId?: string } | null>(null);
  const toolHoldRef = useRef(false);

  const { getInternalNode, getViewport, setViewport, getNodes, getEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand, submitOperation } = useFlowContext();
  const storeApi = useStoreApi();
  const acquireTool = useFlowExpandInteractionStore((s) => s.acquire);
  const releaseTool = useFlowExpandInteractionStore((s) => s.release);
  const beginSubmitLock = useFlowExpandInteractionStore((s) => s.beginSubmit);
  const endSubmitLock = useFlowExpandInteractionStore((s) => s.endSubmit);
  const activeToolNodeId = useFlowExpandInteractionStore((s) => s.expandNodeId);

  const { mutateAsync: createVideoEnhance } = useCanvasVideoEnhance();
  const { data: pricingRules, isPending: pricingPending, isError: pricingError } = usePricing();

  const sourceVideo = videoObjects[0];
  const sourceDuration = Number(sourceVideo?.duration) || 0;

  const source: VideoEnhanceSourceInfo = useMemo(
    () => ({
      duration: sourceDuration,
      width: sourceSize.width,
      height: sourceSize.height,
      fps: sourceFps,
    }),
    [sourceDuration, sourceFps, sourceSize.height, sourceSize.width],
  );

  const estimatedCreditsCents = useMemo(
    () =>
      estimateVideoEnhanceTaskCreditsCents({
        draft,
        source,
        pricingRules,
        pricingPending,
        pricingError,
      }),
    [draft, pricingError, pricingPending, pricingRules, source],
  );

  const centerNodeInViewport = useCallback(() => {
    const internal = getInternalNode(nodeId);
    if (!internal) return false;
    const { width: paneW, height: paneH } = storeApi.getState();
    if (!(paneW > 0 && paneH > 0)) return false;
    const w = internal.measured.width ?? 0;
    const h = internal.measured.height ?? 0;
    const { x, y } = internal.internals.positionAbsolute;
    const { zoom } = getViewport();
    void setViewport(
      {
        x: paneW / 2 - (x + w / 2) * zoom,
        y: paneH / 2 - (y + h / 2) * zoom,
        zoom,
      },
      { duration: 0 },
    );
    return true;
  }, [getInternalNode, getViewport, nodeId, setViewport, storeApi]);

  const open = useCallback(() => {
    if (!sourceVideo?.url) {
      toast.error(tTools("toast.noVideo"));
      return;
    }
    if (sourceDuration <= 0) {
      toast.error(tTools("toast.durationUnavailable"));
      return;
    }
    if (!acquireTool(nodeId, { blockSelection: false })) {
      toast.error(tTools("toast.toolBusy"));
      return;
    }
    toolHoldRef.current = true;
    sourceIdentityRef.current = {
      url: sourceVideo.url,
      assetId: sourceVideo.assetId,
    };
    setDraft(DEFAULT_VIDEO_ENHANCE_DRAFT);
    setSourceFps(null);
    setFpsProbeStatus("loading");
    setSourceSize({ width: 0, height: 0 });
    setIsVideoEnhanceMode(true);
  }, [acquireTool, nodeId, sourceDuration, sourceVideo, tTools]);

  const close = useCallback(() => {
    if (submitLockRef.current) return;
    sourceIdentityRef.current = null;
    setIsVideoEnhanceMode(false);
    setDraft(DEFAULT_VIDEO_ENHANCE_DRAFT);
    setSourceFps(null);
    setFpsProbeStatus("idle");
    setSourceSize({ width: 0, height: 0 });
  }, []);

  useEffect(() => {
    if (!isVideoEnhanceMode) return;
    const opened = sourceIdentityRef.current;
    if (!opened) return;
    if (sourceVideo?.url !== opened.url || sourceVideo?.assetId !== opened.assetId) {
      close();
    }
  }, [close, isVideoEnhanceMode, sourceVideo?.assetId, sourceVideo?.url]);

  useEffect(() => {
    if (!isVideoEnhanceMode) return;
    if (activeToolNodeId && activeToolNodeId !== nodeId) {
      close();
    }
  }, [activeToolNodeId, close, isVideoEnhanceMode, nodeId]);

  useEffect(() => {
    return () => {
      if (toolHoldRef.current) {
        toolHoldRef.current = false;
        releaseTool(nodeId);
      }
    };
  }, [nodeId, releaseTool]);

  useEffect(() => {
    if (!isVideoEnhanceMode) return;
    // The open handler already acquired the tool. Never steal it back on re-render.
    return () => {
      toolHoldRef.current = false;
      releaseTool(nodeId);
    };
  }, [isVideoEnhanceMode, nodeId, releaseTool]);

  useEffect(() => {
    if (!isVideoEnhanceMode) return;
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
  }, [centerNodeInViewport, isVideoEnhanceMode]);

  useEffect(() => {
    if (!isVideoEnhanceMode) return;
    const read = () => {
      const size = getSourceMediaSize?.();
      if (size && size.width > 0 && size.height > 0) {
        setSourceSize(size);
      }
    };
    read();
    const id = window.setInterval(read, 250);
    return () => window.clearInterval(id);
  }, [getSourceMediaSize, isVideoEnhanceMode]);

  useEffect(() => {
    if (!isVideoEnhanceMode) return;
    const url = sourceVideo?.url;
    if (!url) return;
    let cancelled = false;
    void (async () => {
      const fps = await probeVideoEnhanceSourceFps(url);
      if (cancelled) return;
      if (fps === null) {
        setSourceFps(null);
        setFpsProbeStatus("failed");
        setDraft((current) => applyVideoEnhanceFpsProbeFailure(current));
        return;
      }
      setSourceFps(fps);
      setFpsProbeStatus("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [isVideoEnhanceMode, sourceVideo?.url]);

  const submit = useCallback(async () => {
    if (submitLockRef.current) return;

    const url = sourceVideo?.url;
    if (!url) {
      toast.error(tTools("toast.noVideo"));
      return;
    }

    const mediaSize = getSourceMediaSize?.();
    const submitSource: VideoEnhanceSourceInfo = {
      duration: sourceDuration,
      width: mediaSize?.width || sourceSize.width,
      height: mediaSize?.height || sourceSize.height,
      fps: sourceFps,
    };

    if (!(submitSource.width > 0) || !(submitSource.height > 0)) {
      toast.error(tTools("toast.videoNotReady"));
      return;
    }

    const blockReason = resolveVideoEnhanceSubmitBlockReason({
      isSubmitting,
      fpsProbeStatus,
      draft,
      source: submitSource,
      estimatedCreditsCents,
      pricingPending,
      pricingError,
      t: tTools,
    });
    if (blockReason) {
      toast.error(blockReason);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    beginSubmitLock(nodeId);

    let createdNodeId = "";
    let taskCreated = false;

    try {
      const added = addNodeAfter(nodeId, VIDEO_ENHANCE_RESULT_NODE_TYPE, {
        data: createVideoEnhanceResultNodeData(tTools),
      });
      if (!added) {
        toast.error(tTools("toast.noResultNode"));
        return;
      }

      createdNodeId = added.nodeId;
      const flushed = await flushToolCreatedNodes({
        t: tTools,
        flushCommands,
        dropPendingForCreatedNodes,
        createdNodeIds: [createdNodeId],
        getNodes,
        getEdges,
        setNodes,
        setEdges,
      });
      if (!flushed) return;

      const { taskId } = await createVideoEnhance({
        ...buildVideoEnhanceSubmitBody(draft, submitSource),
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: createdNodeId,
        sourceNodeId: nodeId,
        sourceAssetId: sourceVideo?.assetId,
        sourceVideoUrl: url,
        sourceDuration,
        sourceWidth: submitSource.width,
        sourceHeight: submitSource.height,
        sourceFps,
      });
      taskCreated = true;

      bindGenerationTaskId({
        dispatchCommand,
        nodeId: createdNodeId,
        taskId,
        setNodes,
        updateSingleNode,
      });
      toast.success(tTools("toast.enhanceCreated"));

      submitLockRef.current = false;
      setIsVideoEnhanceMode(false);
      setDraft(DEFAULT_VIDEO_ENHANCE_DRAFT);
      setSourceFps(null);
      setFpsProbeStatus("idle");
      setSourceSize({ width: 0, height: 0 });
    } catch (error) {
      const message = error instanceof Error ? error.message : tTools("toast.enhanceCreateFailed");
      toast.error(message);

      const action = resolveVideoEnhanceSubmitFailure({ taskCreated, createdNodeId });
      if (action === "remove-node-and-edge") {
        await rollbackFlushedToolNodes({
          submitOperation,
          projectId,
          nodeIds: [createdNodeId],
          getNodes,
          getEdges,
        });
      } else if (action === "mark-failed") {
        patchToolNodeData({
          dispatchCommand,
          projectId,
          nodeId: createdNodeId,
          data: { status: "failed", error: message },
          setNodes,
          updateSingleNode,
        });
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
      endSubmitLock(nodeId);
    }
  }, [
    addNodeAfter,
    beginSubmitLock,
    createVideoEnhance,
    draft,
    endSubmitLock,
    estimatedCreditsCents,
    fpsProbeStatus,
    getEdges,
    getNodes,
    getSourceMediaSize,
    isSubmitting,
    nodeId,
    pricingError,
    pricingPending,
    projectId,
    setEdges,
    setNodes,
    sourceDuration,
    sourceFps,
    sourceSize.height,
    sourceSize.width,
    sourceVideo,
    updateSingleNode,
    dispatchCommand,
    flushCommands,
    dropPendingForCreatedNodes,
    submitOperation,
  tTools]);

  return {
    isVideoEnhanceMode,
    nodeName,
    draft,
    setDraft,
    isSubmitting,
    sourceDuration,
    sourceWidth: sourceSize.width,
    sourceHeight: sourceSize.height,
    sourceFps,
    fpsProbeStatus,
    estimatedCreditsCents,
    pricingPending,
    pricingError,
    canOpen: Boolean(sourceVideo?.url),
    open,
    close,
    submit,
  };
}
