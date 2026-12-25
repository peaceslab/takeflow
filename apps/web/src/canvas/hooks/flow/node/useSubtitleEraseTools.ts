"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow, useStoreApi, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useCanvasSubtitleErase } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { estimateCreditsCents } from "@canvas/lib/creditsPricing";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import type { NodeType } from "@canvas/lib/flow/constants";
import {
  DEFAULT_SUBTITLE_ERASE_DRAFT,
  MAX_SUBTITLE_ERASE_REGIONS,
  SUBTITLE_ERASE_RESULT_NODE_TYPE,
  buildSubtitleEraseSubmitBody,
  createSubtitleEraseResultNodeData,
  isSubtitleEraseInputWithin2K,
  resolveSubtitleEraseBillableSeconds,
  resolveSubtitleErasePricingBlockReason,
  resolveSubtitleEraseSubmitFailure,
  validateSubtitleEraseDraft,
  type NormalizedSubtitleEraseRect,
  type SubtitleEraseDraft,
} from "@canvas/lib/flow/subtitleErase";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";

/** 与 migration 209 的 credit_pricing 维度一致（无 providers 行，provider = model） */
const SUBTITLE_ERASE_PROVIDER_ID = "volcengine-mediakit";
const SUBTITLE_ERASE_GENERATION_MODE = "subtitle-erase";
const DEFAULT_REGION: NormalizedSubtitleEraseRect = {
  topLeftX: 0.15,
  topLeftY: 0.78,
  bottomRightX: 0.85,
  bottomRightY: 0.94,
};

export interface SubtitleEraseVideoObject {
  url: string;
  assetId?: string;
  duration?: number;
}

export interface UseSubtitleEraseToolsParams {
  nodeId: string;
  nodeName: string;
  projectId?: string;
  videoObjects: SubtitleEraseVideoObject[];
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

/**
 * 视频节点字幕擦除的本地编辑生命周期与任务提交。
 * 草稿只存在于内存，不进 Flow autosave；只有任务参数与下游节点进入持久化链路。
 */
export function useSubtitleEraseTools({
  nodeId,
  nodeName,
  projectId,
  videoObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
  getSourceMediaSize,
}: UseSubtitleEraseToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isSubtitleEraseMode, setIsSubtitleEraseMode] = useState(false);
  const [draft, setDraft] = useState<SubtitleEraseDraft>(DEFAULT_SUBTITLE_ERASE_DRAFT);
  const [selectedRegionIndex, setSelectedRegionIndex] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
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

  const { mutateAsync: createSubtitleErase } = useCanvasSubtitleErase();
  const { data: pricingRules, isPending: pricingPending, isError: pricingError } = usePricing();

  // 始终处理当前节点的第一个视频，不提供结果选择器
  const sourceVideo = videoObjects[0];
  const sourceDuration = Number(sourceVideo?.duration) || 0;

  const billableSeconds = useMemo(
    () => resolveSubtitleEraseBillableSeconds(sourceDuration, draft.timeSegmentFilter),
    [draft.timeSegmentFilter, sourceDuration],
  );

  const estimatedCreditsCents = useMemo(() => {
    if (pricingPending || pricingError || !pricingRules) return null;
    if (billableSeconds <= 0) return null;
    return estimateCreditsCents({
      pricingRules,
      providers: undefined,
      providerId: SUBTITLE_ERASE_PROVIDER_ID,
      generationMode: SUBTITLE_ERASE_GENERATION_MODE,
      resolution: "default",
      duration: billableSeconds,
    });
  }, [billableSeconds, pricingError, pricingPending, pricingRules]);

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
    // 每次进入都从默认草稿开始，不读取节点上的历史配置
    sourceIdentityRef.current = {
      url: sourceVideo.url,
      assetId: sourceVideo.assetId,
    };
    setDraft(DEFAULT_SUBTITLE_ERASE_DRAFT);
    setSelectedRegionIndex(null);
    setIsSubtitleEraseMode(true);
  }, [acquireTool, nodeId, sourceDuration, sourceVideo, tTools]);

  const close = useCallback(() => {
    if (submitLockRef.current) return;
    sourceIdentityRef.current = null;
    setIsSubtitleEraseMode(false);
    setDraft(DEFAULT_SUBTITLE_ERASE_DRAFT);
    setSelectedRegionIndex(null);
  }, []);

  useEffect(() => {
    if (!isSubtitleEraseMode) return;
    const opened = sourceIdentityRef.current;
    if (!opened) return;
    if (sourceVideo?.url !== opened.url || sourceVideo?.assetId !== opened.assetId) {
      close();
    }
  }, [close, isSubtitleEraseMode, sourceVideo?.assetId, sourceVideo?.url]);

  useEffect(() => {
    if (!isSubtitleEraseMode) return;
    if (activeToolNodeId && activeToolNodeId !== nodeId) {
      close();
    }
  }, [activeToolNodeId, close, isSubtitleEraseMode, nodeId]);

  useEffect(() => {
    return () => {
      if (toolHoldRef.current) {
        toolHoldRef.current = false;
        releaseTool(nodeId);
      }
    };
  }, [nodeId, releaseTool]);

  useEffect(() => {
    if (!isSubtitleEraseMode) return;
    // The open handler already acquired the tool. Never steal it back on re-render.
    return () => {
      toolHoldRef.current = false;
      releaseTool(nodeId);
    };
  }, [isSubtitleEraseMode, nodeId, releaseTool]);

  useEffect(() => {
    if (!isSubtitleEraseMode) return;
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
  }, [centerNodeInViewport, isSubtitleEraseMode]);

  const setRegions = useCallback((regions: NormalizedSubtitleEraseRect[]) => {
    setDraft((current) => ({ ...current, eraseRatioLocations: regions }));
  }, []);

  const addRegion = useCallback(() => {
    setDraft((current) => {
      if (current.eraseRatioLocations.length >= MAX_SUBTITLE_ERASE_REGIONS) return current;
      const regions = [...current.eraseRatioLocations, DEFAULT_REGION];
      setSelectedRegionIndex(regions.length - 1);
      return { ...current, eraseRatioLocations: regions };
    });
  }, []);

  const deleteSelectedRegion = useCallback(() => {
    if (selectedRegionIndex === null) return;
    setDraft((current) => ({
      ...current,
      eraseRatioLocations: current.eraseRatioLocations.filter(
        (_, index) => index !== selectedRegionIndex,
      ),
    }));
    setSelectedRegionIndex(null);
  }, [selectedRegionIndex]);

  const clearRegions = useCallback(() => {
    setDraft((current) => ({ ...current, eraseRatioLocations: [] }));
    setSelectedRegionIndex(null);
  }, []);

  const submit = useCallback(async () => {
    if (submitLockRef.current) return;

    const url = sourceVideo?.url;
    if (!url) {
      toast.error(tTools("toast.noVideo"));
      return;
    }

    const errors = validateSubtitleEraseDraft(draft, sourceDuration, tTools);
    if (errors.length > 0) {
      toast.error(errors[0]);
      return;
    }

    const pricingBlock = resolveSubtitleErasePricingBlockReason({
      estimatedCreditsCents,
      pricingPending,
      pricingError,
      t: tTools,
    });
    if (pricingBlock) {
      toast.error(pricingBlock);
      return;
    }

    const mediaSize = getSourceMediaSize?.();
    if (!mediaSize || mediaSize.width <= 0 || mediaSize.height <= 0) {
      toast.error(tTools("toast.videoNotReady"));
      return;
    }
    if (!isSubtitleEraseInputWithin2K(mediaSize.width, mediaSize.height)) {
      toast.error(tTools("toast.eraseOver2k"));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    beginSubmitLock(nodeId);

    let createdNodeId = "";
    let taskCreated = false;

    try {
      const added = addNodeAfter(nodeId, SUBTITLE_ERASE_RESULT_NODE_TYPE, {
        data: createSubtitleEraseResultNodeData(tTools),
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

      const { taskId } = await createSubtitleErase({
        ...buildSubtitleEraseSubmitBody(draft),
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: createdNodeId,
        sourceNodeId: nodeId,
        sourceAssetId: sourceVideo?.assetId,
        sourceVideoUrl: url,
        sourceDuration,
      });
      taskCreated = true;

      bindGenerationTaskId({
        dispatchCommand,
        nodeId: createdNodeId,
        taskId,
        setNodes,
        updateSingleNode,
      });
      toast.success(tTools("toast.eraseCreated"));

      submitLockRef.current = false;
      setIsSubtitleEraseMode(false);
      setDraft(DEFAULT_SUBTITLE_ERASE_DRAFT);
      setSelectedRegionIndex(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : tTools("toast.eraseCreateFailed");
      toast.error(message);

      const action = resolveSubtitleEraseSubmitFailure({ taskCreated, createdNodeId });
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
    createSubtitleErase,
    draft,
    endSubmitLock,
    estimatedCreditsCents,
    getEdges,
    getNodes,
    getSourceMediaSize,
    nodeId,
    pricingError,
    pricingPending,
    projectId,
    setEdges,
    setNodes,
    sourceDuration,
    sourceVideo,
    updateSingleNode,
    dispatchCommand,
    flushCommands,
    dropPendingForCreatedNodes,
    submitOperation,
  tTools]);

  return {
    isSubtitleEraseMode,
    nodeName,
    draft,
    setDraft,
    selectedRegionIndex,
    setSelectedRegionIndex,
    setRegions,
    isSubmitting,
    sourceDuration,
    billableSeconds,
    estimatedCreditsCents,
    pricingPending,
    pricingError,
    canOpen: Boolean(sourceVideo?.url),
    open,
    close,
    addRegion,
    deleteSelectedRegion,
    clearRegions,
    submit,
  };
}
