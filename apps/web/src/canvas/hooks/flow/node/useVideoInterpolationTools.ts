"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow, useStoreApi, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useCanvasVideoInterpolation } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import type { PricingRule } from "@canvas/lib/api/credits";
import { estimateCreditsCents } from "@canvas/lib/creditsPricing";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import type { NodeType } from "@canvas/lib/flow/constants";
import {
  DEFAULT_VIDEO_INTERPOLATION_DRAFT,
  VIDEO_INTERPOLATION_RESULT_NODE_TYPE,
  buildVideoInterpolationSubmitBody,
  createVideoInterpolationResultNodeData,
  defaultInterpolationFps,
  resolveVideoInterpolationCoefficient,
  resolveVideoInterpolationOutputTier,
  resolveVideoInterpolationSubmitBlockReason,
  resolveVideoInterpolationSubmitFailure,
  type VideoInterpolationDraft,
  type VideoInterpolationFpsProbeStatus,
  type VideoInterpolationSourceInfo,
} from "@canvas/lib/flow/videoInterpolation";
import {
  probeVideoUrlMetadata,
  type ProbeVideoFpsOptions,
  type VideoFpsInputFactory,
  type VideoProbeMetadata,
} from "@canvas/lib/media/probeVideoFpsMediabunny";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";

export const VIDEO_INTERPOLATION_PROVIDER_ID = "volcengine-mediakit";
export const VIDEO_INTERPOLATION_GENERATION_MODE = "video-interpolation";

export type { VideoInterpolationFpsProbeStatus };

export interface VideoInterpolationVideoObject {
  url: string;
  assetId?: string;
  duration?: number;
}

export interface UseVideoInterpolationToolsParams {
  nodeId: string;
  nodeName: string;
  projectId?: string;
  videoObjects: VideoInterpolationVideoObject[];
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

export type ProbeVideoInterpolationMetadataFn = (
  url: string,
  createInputOrOptions?: VideoFpsInputFactory | ProbeVideoFpsOptions,
) => Promise<VideoProbeMetadata>;

export async function probeVideoInterpolationSourceMetadata(
  url: string,
  deps: {
    getAccessibleUrl?: (url: string) => Promise<string>;
    probeMetadata?: ProbeVideoInterpolationMetadataFn;
  } = {},
): Promise<VideoProbeMetadata> {
  const getAccessibleUrl = deps.getAccessibleUrl ?? getOssAccessibleUrl;
  const probeMetadata = deps.probeMetadata ?? probeVideoUrlMetadata;

  let accessibleUrl = url;
  try {
    accessibleUrl = (await getAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }

  return probeMetadata(accessibleUrl, { cacheKey: url });
}

export function estimateVideoInterpolationTaskCreditsCents(params: {
  draft: VideoInterpolationDraft;
  source: VideoInterpolationSourceInfo;
  pricingRules: PricingRule[] | undefined;
  pricingPending: boolean;
  pricingError: boolean;
}): number | null {
  if (params.pricingPending || params.pricingError || !params.pricingRules?.length) {
    return null;
  }
  const hasInterpolationRule = params.pricingRules.some(
    (item) =>
      item.generationMode === VIDEO_INTERPOLATION_GENERATION_MODE &&
      item.unitType === "per_video_interpolation",
  );
  if (!hasInterpolationRule) return null;
  if (!(params.source.duration > 0)) return null;
  const tier = resolveVideoInterpolationOutputTier(params.source.width, params.source.height);
  if (tier === null) return null;
  const coefficient = resolveVideoInterpolationCoefficient(tier, params.draft.targetFps);
  return estimateCreditsCents({
    pricingRules: params.pricingRules,
    providers: undefined,
    providerId: VIDEO_INTERPOLATION_PROVIDER_ID,
    generationMode: VIDEO_INTERPOLATION_GENERATION_MODE,
    resolution: "default",
    duration: params.source.duration,
    videoEnhanceCoefficient: coefficient,
  });
}

/**
 * 视频节点插帧的本地编辑生命周期与任务提交。
 * 草稿只存在于内存，不进 Flow autosave；只有任务参数与下游节点进入持久化链路。
 */
export function useVideoInterpolationTools({
  nodeId,
  nodeName,
  projectId,
  videoObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
  getSourceMediaSize,
}: UseVideoInterpolationToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isVideoInterpolationMode, setIsVideoInterpolationMode] = useState(false);
  const [draft, setDraft] = useState<VideoInterpolationDraft>(
    DEFAULT_VIDEO_INTERPOLATION_DRAFT,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sourceFps, setSourceFps] = useState<number | null>(null);
  const [fpsProbeStatus, setFpsProbeStatus] =
    useState<VideoInterpolationFpsProbeStatus>("idle");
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

  const { mutateAsync: createVideoInterpolation } = useCanvasVideoInterpolation();
  const { data: pricingRules, isPending: pricingPending, isError: pricingError } = usePricing();

  const sourceVideo = videoObjects[0];
  const sourceDuration = Number(sourceVideo?.duration) || 0;

  const source: VideoInterpolationSourceInfo = useMemo(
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
      estimateVideoInterpolationTaskCreditsCents({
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
    setDraft(DEFAULT_VIDEO_INTERPOLATION_DRAFT);
    setSourceFps(null);
    setFpsProbeStatus("loading");
    setSourceSize({ width: 0, height: 0 });
    setIsVideoInterpolationMode(true);
  }, [acquireTool, nodeId, sourceDuration, sourceVideo, tTools]);

  const close = useCallback(() => {
    if (submitLockRef.current) return;
    sourceIdentityRef.current = null;
    setIsVideoInterpolationMode(false);
    setDraft(DEFAULT_VIDEO_INTERPOLATION_DRAFT);
    setSourceFps(null);
    setFpsProbeStatus("idle");
    setSourceSize({ width: 0, height: 0 });
  }, []);

  useEffect(() => {
    if (!isVideoInterpolationMode) return;
    const opened = sourceIdentityRef.current;
    if (!opened) return;
    if (sourceVideo?.url !== opened.url || sourceVideo?.assetId !== opened.assetId) {
      close();
    }
  }, [close, isVideoInterpolationMode, sourceVideo?.assetId, sourceVideo?.url]);

  useEffect(() => {
    if (!isVideoInterpolationMode) return;
    if (activeToolNodeId && activeToolNodeId !== nodeId) {
      close();
    }
  }, [activeToolNodeId, close, isVideoInterpolationMode, nodeId]);

  useEffect(() => {
    return () => {
      if (toolHoldRef.current) {
        toolHoldRef.current = false;
        releaseTool(nodeId);
      }
    };
  }, [nodeId, releaseTool]);

  useEffect(() => {
    if (!isVideoInterpolationMode) return;
    // The open handler already acquired the tool. Never steal it back on re-render.
    return () => {
      toolHoldRef.current = false;
      releaseTool(nodeId);
    };
  }, [isVideoInterpolationMode, nodeId, releaseTool]);

  useEffect(() => {
    if (!isVideoInterpolationMode) return;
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
  }, [centerNodeInViewport, isVideoInterpolationMode]);

  useEffect(() => {
    if (!isVideoInterpolationMode) return;
    const read = () => {
      const size = getSourceMediaSize?.();
      if (size && size.width > 0 && size.height > 0) {
        setSourceSize(size);
      }
    };
    read();
    const id = window.setInterval(read, 250);
    return () => window.clearInterval(id);
  }, [getSourceMediaSize, isVideoInterpolationMode]);

  useEffect(() => {
    if (!isVideoInterpolationMode) return;
    const url = sourceVideo?.url;
    if (!url) return;
    let cancelled = false;
    void (async () => {
      const metadata = await probeVideoInterpolationSourceMetadata(url);
      if (cancelled) return;
      if (metadata.fps === null) {
        setSourceFps(null);
        setFpsProbeStatus("failed");
        return;
      }
      setSourceFps(metadata.fps);
      setFpsProbeStatus("ready");
      setDraft({ targetFps: defaultInterpolationFps(metadata.fps) });
      if (metadata.width && metadata.height) {
        setSourceSize((current) =>
          current.width > 0 && current.height > 0
            ? current
            : { width: metadata.width!, height: metadata.height! },
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isVideoInterpolationMode, sourceVideo?.url]);

  const submit = useCallback(async () => {
    if (submitLockRef.current) return;

    const url = sourceVideo?.url;
    if (!url) {
      toast.error(tTools("toast.noVideo"));
      return;
    }

    const mediaSize = getSourceMediaSize?.();
    const submitSource: VideoInterpolationSourceInfo = {
      duration: sourceDuration,
      width: mediaSize?.width || sourceSize.width,
      height: mediaSize?.height || sourceSize.height,
      fps: sourceFps,
    };

    if (!(submitSource.width > 0) || !(submitSource.height > 0)) {
      toast.error(tTools("toast.videoNotReady"));
      return;
    }

    const blockReason = resolveVideoInterpolationSubmitBlockReason({
      isSubmitting,
      fpsProbeStatus,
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
      const added = addNodeAfter(nodeId, VIDEO_INTERPOLATION_RESULT_NODE_TYPE, {
        data: createVideoInterpolationResultNodeData(tTools),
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

      const { taskId } = await createVideoInterpolation(
        buildVideoInterpolationSubmitBody(draft, submitSource, {
          projectId: projectId !== "new" ? projectId : undefined,
          nodeId: createdNodeId,
          sourceNodeId: nodeId,
          sourceAssetId: sourceVideo?.assetId,
          sourceVideoUrl: url,
        }),
      );
      taskCreated = true;

      bindGenerationTaskId({
        dispatchCommand,
        nodeId: createdNodeId,
        taskId,
        setNodes,
        updateSingleNode,
      });
      toast.success(tTools("toast.interpCreated"));

      submitLockRef.current = false;
      setIsVideoInterpolationMode(false);
      setDraft(DEFAULT_VIDEO_INTERPOLATION_DRAFT);
      setSourceFps(null);
      setFpsProbeStatus("idle");
      setSourceSize({ width: 0, height: 0 });
    } catch (error) {
      const message = error instanceof Error ? error.message : tTools("toast.interpCreateFailed");
      toast.error(message);

      const action = resolveVideoInterpolationSubmitFailure({ taskCreated, createdNodeId });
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
    createVideoInterpolation,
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
    isVideoInterpolationMode,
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
