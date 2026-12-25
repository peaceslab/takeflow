"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import type { NodeType } from "@canvas/lib/flow/constants";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  DEFAULT_AUDIO_ADJUST_PARAMS,
  clampAudioAdjustParams,
  createAudioAdjustResultNodeData,
  formatAudioAdjustNodeName,
  isAudioAdjustIdentity,
  resolveAudioAdjustDuration,
  resolveAudioAdjustErrorMessage,
  type AudioAdjustParams,
} from "@canvas/lib/flow/audioAdjust";
import { AUDIO_CLIP_MIN_DURATION_SEC } from "@canvas/lib/flow/audioClip";
import { orchestrateAudioProcessSubmit } from "@canvas/lib/flow/audioProcessSubmit";
import { adjustAudioBlob } from "@canvas/lib/media/processAudio";
import { downloadVideoClipSourceBlob } from "@canvas/lib/media/trimVideoMediabunny";
import { getAudioDurationFromUrl } from "@canvas/lib/audio/getAudioDuration";
import { useAudioProcessLockStore } from "@canvas/stores/audioProcessLockStore";
import type { AudioClipAudioObject } from "@canvas/hooks/flow/node/useAudioClipTools";

export interface UseAudioAdjustToolsParams {
  nodeId: string;
  projectId?: string;
  audioObjects: AudioClipAudioObject[];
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
}

export function useAudioAdjustTools({
  nodeId,
  projectId,
  audioObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
}: UseAudioAdjustToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand, submitOperation } =
    useFlowContext();
  const sourceAudio = audioObjects[0];
  const knownDuration = Number(sourceAudio?.duration) || 0;

  const [isAudioAdjustMode, setIsAudioAdjustMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [duration, setDuration] = useState(knownDuration);
  const [params, setParamsState] = useState<AudioAdjustParams>(
    DEFAULT_AUDIO_ADJUST_PARAMS,
  );

  const isSubmittingRef = useRef(false);
  const loadRequestRef = useRef(0);
  const sourceIdentityRef = useRef<{ url: string; assetId?: string } | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const { getNodes, getEdges, fitView } = useReactFlow();
  const isLocked = useAudioProcessLockStore((state) => state.isProcessing(nodeId));

  const stopPreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.src = "";
    }
    previewAudioRef.current = null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setIsPreviewing(false);
  }, []);

  const close = useCallback(() => {
    loadRequestRef.current += 1;
    sourceIdentityRef.current = null;
    stopPreview();
    setIsAudioAdjustMode(false);
    setParamsState(DEFAULT_AUDIO_ADJUST_PARAMS);
  }, [stopPreview]);

  const open = useCallback(() => {
    if (isLocked || isSubmittingRef.current) {
      toast.error(tTools("toast.audioProcessing"));
      return;
    }
    if (!sourceAudio?.url) {
      toast.error(tTools("toast.noAudio"));
      return;
    }
    sourceIdentityRef.current = {
      url: sourceAudio.url,
      assetId: sourceAudio.assetId,
    };
    setParamsState(DEFAULT_AUDIO_ADJUST_PARAMS);
    setIsAudioAdjustMode(true);

    const requestId = loadRequestRef.current + 1;
    loadRequestRef.current = requestId;
    void (async () => {
      try {
        let nextDuration = knownDuration;
        if (!(nextDuration >= AUDIO_CLIP_MIN_DURATION_SEC)) {
          nextDuration = await getAudioDurationFromUrl(sourceAudio.url);
        }
        if (loadRequestRef.current !== requestId) return;
        if (!(nextDuration >= AUDIO_CLIP_MIN_DURATION_SEC)) {
          toast.error(tTools("toast.audioDurationUnavailable"));
          close();
          return;
        }
        setDuration(nextDuration);
      } catch {
        if (loadRequestRef.current !== requestId) return;
        toast.error(tTools("toast.audioDurationUnavailable"));
        close();
      }
    })();
  }, [close, isLocked, knownDuration, sourceAudio, tTools]);

  useEffect(() => {
    if (!isAudioAdjustMode) return;
    const opened = sourceIdentityRef.current;
    if (!opened) return;
    if (sourceAudio?.url !== opened.url || sourceAudio?.assetId !== opened.assetId) {
      close();
    }
  }, [close, isAudioAdjustMode, sourceAudio?.assetId, sourceAudio?.url]);

  const setParams = useCallback(
    (patch: Partial<AudioAdjustParams>) => {
      stopPreview();
      setParamsState((current) =>
        clampAudioAdjustParams({ ...current, ...patch }, duration),
      );
    },
    [duration, stopPreview],
  );

  const reset = useCallback(() => {
    stopPreview();
    setParamsState(clampAudioAdjustParams(DEFAULT_AUDIO_ADJUST_PARAMS, duration));
  }, [duration, stopPreview]);

  const preview = useCallback(async () => {
    if (!sourceAudio?.url) return;
    if (isPreviewing) {
      stopPreview();
      return;
    }
    try {
      const sourceBlob = await downloadVideoClipSourceBlob(sourceAudio.url);
      const processed = isAudioAdjustIdentity(params)
        ? { blob: sourceBlob }
        : await adjustAudioBlob(sourceBlob, params);
      stopPreview();
      const url = URL.createObjectURL(processed.blob);
      previewUrlRef.current = url;
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.addEventListener("ended", () => setIsPreviewing(false));
      await audio.play();
      setIsPreviewing(true);
    } catch {
      stopPreview();
      toast.error(tTools("audioAdjust.previewFailed"));
    }
  }, [isPreviewing, params, sourceAudio, stopPreview, tTools]);

  const submit = useCallback(async () => {
    if (isSubmittingRef.current) return;
    if (isLocked) {
      toast.error(tTools("toast.audioProcessing"));
      return;
    }
    const url = sourceAudio?.url;
    if (!url) {
      toast.error(tTools("toast.noAudio"));
      return;
    }
    if (isAudioAdjustIdentity(params)) {
      toast.error(tTools("audioAdjust.needChange"));
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    stopPreview();

    try {
      const nextDuration = resolveAudioAdjustDuration(duration, params.speed);
      await orchestrateAudioProcessSubmit({
        sourceId: nodeId,
        sourceUrl: url,
        sourceAssetId: sourceAudio?.assetId,
        projectId,
        resultName: formatAudioAdjustNodeName(tTools),
        resultDuration: nextDuration,
        resultNodeData: createAudioAdjustResultNodeData(
          formatAudioAdjustNodeName(tTools),
          params,
        ),
        fileName: `audio_adjust_${Date.now()}.wav`,
        successToastKey: "toast.audioAdjustDone",
        successToastFallback: "调声完成",
        addNodeAfter,
        getNodes,
        getEdges,
        setNodes,
        setEdges,
        updateSingleNode,
        flushCommands,
        dropPendingForCreatedNodes,
        dispatchCommand,
        submitOperation,
        t: tTools,
        processBlob: (blob) => adjustAudioBlob(blob, params),
        onResultNodeCreated: (createdId) => {
          close();
          window.setTimeout(() => {
            fitView({ nodes: [{ id: createdId }], padding: 0.2, duration: 300 });
          }, 100);
        },
      });
    } catch (error) {
      toast.error(resolveAudioAdjustErrorMessage(error, tTools));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [
    addNodeAfter,
    close,
    dispatchCommand,
    dropPendingForCreatedNodes,
    duration,
    fitView,
    flushCommands,
    getEdges,
    getNodes,
    isLocked,
    nodeId,
    params,
    projectId,
    setEdges,
    setNodes,
    sourceAudio,
    stopPreview,
    submitOperation,
    tTools,
    updateSingleNode,
  ]);

  return {
    isAudioAdjustMode,
    isSubmitting,
    isBusy: isSubmitting || isLocked,
    isPreviewing,
    duration,
    params,
    confirmDisabled: isAudioAdjustIdentity(params),
    open,
    close,
    setParams,
    reset,
    preview,
    submit,
  };
}
