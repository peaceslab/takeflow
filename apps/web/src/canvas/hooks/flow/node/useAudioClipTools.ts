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
  AUDIO_CLIP_LARGE_FILE_BYTES,
  AUDIO_CLIP_MIN_DURATION_SEC,
  clampAudioClipRange,
  createAudioClipResultNodeData,
  formatAudioClipNodeName,
  isAudioClipRangeValid,
  resolveAudioClipDefaultRange,
  resolveAudioClipErrorMessage,
  type AudioClipRange,
} from "@canvas/lib/flow/audioClip";
import { orchestrateAudioProcessSubmit } from "@canvas/lib/flow/audioProcessSubmit";
import { clipAudioBlob, decodeAudioBlob, extractWaveformPeaks } from "@canvas/lib/media/processAudio";
import { downloadVideoClipSourceBlob } from "@canvas/lib/media/trimVideoMediabunny";
import { getAudioDurationFromUrl } from "@canvas/lib/audio/getAudioDuration";
import { useAudioProcessLockStore } from "@canvas/stores/audioProcessLockStore";

export type AudioClipAudioObject = {
  url: string;
  assetId?: string;
  duration?: number;
  fileSize?: number;
};

export interface UseAudioClipToolsParams {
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

export function useAudioClipTools({
  nodeId,
  projectId,
  audioObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
}: UseAudioClipToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand, submitOperation } =
    useFlowContext();
  const sourceAudio = audioObjects[0];
  const knownDuration = Number(sourceAudio?.duration) || 0;

  const [isAudioClipMode, setIsAudioClipMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duration, setDuration] = useState(knownDuration);
  const [range, setRangeState] = useState<AudioClipRange>({ start: 0, end: 0 });
  const [playhead, setPlayheadState] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);

  const isSubmittingRef = useRef(false);
  const loadRequestRef = useRef(0);
  const sourceIdentityRef = useRef<{ url: string; assetId?: string } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const { getNodes, getEdges, fitView } = useReactFlow();
  const isLocked = useAudioProcessLockStore((state) => state.isProcessing(nodeId));

  const stopPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
    }
    setIsPlaying(false);
  }, []);

  const close = useCallback(() => {
    loadRequestRef.current += 1;
    sourceIdentityRef.current = null;
    stopPreview();
    setIsAudioClipMode(false);
    setPeaks(null);
    setPlayheadState(0);
    setRangeState({ start: 0, end: 0 });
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
    setIsPlaying(false);
    setPeaks(null);
    setIsAudioClipMode(true);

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
        const nextRange = resolveAudioClipDefaultRange(nextDuration);
        setDuration(nextDuration);
        setRangeState(nextRange);
        setPlayheadState(nextRange.start);

        const blob = await downloadVideoClipSourceBlob(sourceAudio.url);
        if (loadRequestRef.current !== requestId) return;
        const decoded = await decodeAudioBlob(blob);
        if (loadRequestRef.current !== requestId) return;
        setDuration(decoded.duration || nextDuration);
        setPeaks(extractWaveformPeaks(decoded, 480));
      } catch {
        if (loadRequestRef.current !== requestId) return;
        toast.error(tTools("audioClip.decode"));
        close();
      }
    })();
  }, [close, isLocked, knownDuration, sourceAudio, tTools]);

  useEffect(() => {
    if (!isAudioClipMode) return;
    const opened = sourceIdentityRef.current;
    if (!opened) return;
    if (sourceAudio?.url !== opened.url || sourceAudio?.assetId !== opened.assetId) {
      close();
    }
  }, [close, isAudioClipMode, sourceAudio?.assetId, sourceAudio?.url]);

  useEffect(() => {
    if (!isAudioClipMode || !sourceAudio?.url) return;
    const audio = new Audio(sourceAudio.url);
    audio.preload = "auto";
    audioRef.current = audio;
    const onTime = () => {
      setPlayheadState(audio.currentTime);
      if (audio.currentTime >= range.end - 0.02) {
        audio.pause();
        audio.currentTime = range.end;
        setPlayheadState(range.end);
        setIsPlaying(false);
      }
    };
    const onEnded = () => setIsPlaying(false);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("ended", onEnded);
    return () => {
      audio.pause();
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("ended", onEnded);
      audioRef.current = null;
    };
  }, [isAudioClipMode, range.end, sourceAudio?.url]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !isAudioClipMode) return;
    if (Math.abs(audio.currentTime - playhead) > 0.05 && !isPlaying) {
      audio.currentTime = playhead;
    }
  }, [isAudioClipMode, isPlaying, playhead]);

  const setRange = useCallback(
    (start: number, end: number) => {
      setRangeState(clampAudioClipRange(duration, start, end));
    },
    [duration],
  );

  const setPlayhead = useCallback(
    (time: number) => {
      if (!Number.isFinite(time) || duration <= 0) {
        setPlayheadState(0);
        return;
      }
      setPlayheadState(Math.min(Math.max(0, time), duration));
    },
    [duration],
  );

  const scrubTo = useCallback(
    (time: number) => {
      stopPreview();
      setPlayhead(time);
    },
    [setPlayhead, stopPreview],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    const startAt =
      playhead < range.start || playhead >= range.end - 0.02
        ? range.start
        : playhead;
    audio.currentTime = startAt;
    setPlayheadState(startAt);
    void audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  }, [isPlaying, playhead, range.end, range.start]);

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
    if (!isAudioClipRangeValid(duration, range)) return;
    if (
      typeof sourceAudio.fileSize === "number" &&
      sourceAudio.fileSize >= AUDIO_CLIP_LARGE_FILE_BYTES
    ) {
      toast.warning(tTools("toast.audioLargeFile"));
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    stopPreview();

    try {
      await orchestrateAudioProcessSubmit({
        sourceId: nodeId,
        sourceUrl: url,
        sourceAssetId: sourceAudio?.assetId,
        projectId,
        resultName: formatAudioClipNodeName(range.end - range.start, tTools),
        resultDuration: range.end - range.start,
        resultNodeData: createAudioClipResultNodeData(
          formatAudioClipNodeName(range.end - range.start, tTools),
          {
            trimStart: range.start,
            trimEnd: range.end,
            duration: range.end - range.start,
          },
        ),
        fileName: `audio_clip_${Date.now()}.wav`,
        successToastKey: "toast.audioClipDone",
        successToastFallback: "裁剪完成",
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
        processBlob: (blob) => clipAudioBlob(blob, range.start, range.end),
        onResultNodeCreated: (createdId) => {
          close();
          window.setTimeout(() => {
            fitView({ nodes: [{ id: createdId }], padding: 0.2, duration: 300 });
          }, 100);
        },
      });
    } catch (error) {
      toast.error(resolveAudioClipErrorMessage(error, tTools));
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
    projectId,
    range,
    setEdges,
    setNodes,
    sourceAudio,
    stopPreview,
    submitOperation,
    tTools,
    updateSingleNode,
  ]);

  return {
    isAudioClipMode,
    isSubmitting,
    isBusy: isSubmitting || isLocked,
    range,
    playhead,
    duration,
    isPlaying,
    peaks,
    open,
    close,
    setRange,
    setPlayhead,
    scrubTo,
    togglePlay,
    submit,
  };
}
