"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { createAsset } from "@canvas/lib/api/assets";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import {
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  VIDEO_CLIP_LARGE_FILE_BYTES,
  VIDEO_CLIP_MIN_DURATION_SEC,
  VIDEO_CLIP_RESULT_NODE_TYPE,
  clampVideoClipRange,
  createVideoClipResultNodeData,
  formatVideoClipNodeName,
  isVideoClipRangeValid,
  isVideoClipWebCodecsSupported,
  resolveVideoClipDefaultRange,
  resolveVideoClipErrorMessage,
  resolveVideoClipSubmitFailure,
  type VideoClipRange,
} from "@canvas/lib/flow/videoClip";
import { extractVideoFilmstripCanvases } from "@canvas/lib/media/extractVideoFilmstrip";
import {
  downloadVideoClipSourceBlob,
  trimVideoBlobWithMediabunny,
} from "@canvas/lib/media/trimVideoMediabunny";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import { useVideoClipLockStore } from "@canvas/stores/videoClipLockStore";

export type VideoClipVideoObject = {
  url: string;
  assetId?: string;
  duration?: number;
  fileSize?: number;
};

export type VideoClipFilmstripFrame = { time: number; dataUrl: string };

export interface UseVideoClipToolsParams {
  nodeId: string;
  nodeName: string;
  projectId?: string;
  videoObjects: VideoClipVideoObject[];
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

type VideoClipAssetPayloadInput = {
  fileName: string;
  publicUrl: string;
  fileSize: number;
  projectId?: string;
  sourceNodeType: typeof VIDEO_CLIP_RESULT_NODE_TYPE;
  inputAssetId?: string;
};

export function buildVideoClipAssetPayload({
  fileName,
  publicUrl,
  fileSize,
  projectId,
  sourceNodeType,
  inputAssetId,
}: VideoClipAssetPayloadInput): Parameters<typeof createAsset>[0] {
  return {
    file_name: fileName,
    oss_url: publicUrl,
    file_size: fileSize,
    file_type: "video",
    source_node_type: sourceNodeType,
    ...(projectId && projectId !== "new" ? { project_id: projectId } : {}),
    ...(inputAssetId ? { input_asset_ids: [inputAssetId] } : {}),
  };
}

export type OrchestrateVideoClipSubmitParams = {
  sourceId: string;
  sourceUrl: string;
  range: VideoClipRange;
  duration: number;
  projectId?: string;
  sourceAssetId?: string;
  addNodeAfter: UseVideoClipToolsParams["addNodeAfter"];
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: UseVideoClipToolsParams["setNodes"];
  setEdges: UseVideoClipToolsParams["setEdges"];
  updateSingleNode: UseVideoClipToolsParams["updateSingleNode"];
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  dispatchCommand?: (action: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  onResultNodeCreated?: (resultId: string) => void | Promise<void>;
  beginClipLock?: (sourceId: string, resultId: string) => boolean;
  endClipLock?: (sourceId: string, resultId: string) => void;
  downloadSourceBlob?: (url: string) => Promise<Blob>;
  trimVideo?: (blob: Blob, start: number, end: number) => Promise<Blob>;
  uploadTrimmed?: (blob: Blob, fileName: string) => Promise<{ publicUrl: string }>;
  createAssetRecord?: (
    payload: ReturnType<typeof buildVideoClipAssetPayload>,
  ) => Promise<{ id: string }>;
  t?: CanvasToolsT;
};

async function uploadTrimmedVideoBlob(
  blob: Blob,
  fileName: string,
): Promise<{ publicUrl: string }> {
  const mimeType = blob.type || "video/mp4";
  const file = new File([blob], fileName, { type: mimeType });
  const { url, headers, publicUrl } = await getOssUploadUrl(fileName, mimeType);
  await uploadToOss(file, url, headers);
  return { publicUrl };
}

function assertClipGraphIntact(
  getNodes: () => Node[],
  sourceId: string,
  resultId: string,
) {
  const nodes = getNodes();
  if (
    !nodes.some((node) => node.id === sourceId) ||
    !nodes.some((node) => node.id === resultId)
  ) {
    throw new Error("VIDEO_CLIP_GRAPH_MISSING");
  }
}

export async function orchestrateVideoClipSubmit({
  sourceId,
  sourceUrl,
  range,
  duration: _sourceDuration,
  projectId,
  sourceAssetId,
  addNodeAfter,
  getNodes,
  getEdges: _getEdges,
  setNodes,
  setEdges,
  updateSingleNode,
  flushCommands,
  dropPendingForCreatedNodes,
  dispatchCommand,
  submitOperation,
  onResultNodeCreated,
  beginClipLock = (sourceId, resultId) =>
    useVideoClipLockStore.getState().begin(sourceId, resultId),
  endClipLock = (sourceId, resultId) =>
    useVideoClipLockStore.getState().end(sourceId, resultId),
  downloadSourceBlob = downloadVideoClipSourceBlob,
  trimVideo = trimVideoBlobWithMediabunny,
  uploadTrimmed = uploadTrimmedVideoBlob,
  createAssetRecord = (payload) => createAsset(payload),
  t,
}: OrchestrateVideoClipSubmitParams): Promise<
  "completed" | "rolled_back" | "kept_without_asset"
> {
  const clipDuration = range.end - range.start;
  const added = addNodeAfter(sourceId, VIDEO_CLIP_RESULT_NODE_TYPE, {
    data: createVideoClipResultNodeData(formatVideoClipNodeName(clipDuration, t), {
      trimStart: range.start,
      trimEnd: range.end,
      duration: clipDuration,
    }),
  });
  if (!added) {
    throw new Error("无法创建结果节点");
  }

  const createdNodeId = added.nodeId;
  // 必须在任何 await 之前上锁。flush 会让出事件循环，结果节点此时就会挂载；
  // ProcessedVideoNode 把「pending + 无锁」当成刷新残留，会先标失败。
  if (!beginClipLock(sourceId, createdNodeId)) {
    await rollbackFlushedToolNodes({
      submitOperation,
      projectId,
      nodeIds: [createdNodeId],
      getNodes,
      getEdges: _getEdges,
    });
    throw new Error("无法开始剪辑");
  }

  let assetUrlWritten = false;
  let publicUrl = "";

  const writeCompletedResult = async (url: string, assetId?: string) => {
    const result = serializeMediaResult([
      {
        url,
        ...(assetId ? { assetId } : {}),
        duration: clipDuration,
      },
    ]);
    patchToolNodeData({
      dispatchCommand,
      projectId,
      nodeId: createdNodeId,
      data: { result, status: "completed" },
      setNodes,
      updateSingleNode,
    });
  };

  const rollbackNode = async () => {
    await rollbackFlushedToolNodes({
      submitOperation,
      projectId,
      nodeIds: [createdNodeId],
      getNodes,
      getEdges: _getEdges,
    });
  };

  try {
    const flushed = await flushToolCreatedNodes({
        t,
      flushCommands,
      dropPendingForCreatedNodes,
      createdNodeIds: [createdNodeId],
      getNodes,
      getEdges: _getEdges,
      setNodes,
      setEdges,
    });
    if (!flushed) {
      throw new Error("保存失败");
    }

    const sourceBlob = await downloadSourceBlob(sourceUrl);
    if (sourceBlob.size >= VIDEO_CLIP_LARGE_FILE_BYTES) {
      toast.warning(t?.("toast.largeFile"));
    }
    assertClipGraphIntact(getNodes, sourceId, createdNodeId);

    const trimmed = await trimVideo(sourceBlob, range.start, range.end);
    assertClipGraphIntact(getNodes, sourceId, createdNodeId);
    const fileName = `clip_${Date.now()}.mp4`;
    const uploaded = await uploadTrimmed(trimmed, fileName);
    publicUrl = uploaded.publicUrl;
    assetUrlWritten = true;

    const asset = await createAssetRecord(
      buildVideoClipAssetPayload({
        fileName,
        publicUrl,
        fileSize: trimmed.size,
        projectId,
        sourceNodeType: VIDEO_CLIP_RESULT_NODE_TYPE,
        inputAssetId: sourceAssetId,
      }),
    );

    await writeCompletedResult(publicUrl, asset.id);
    toast.success(t?.("toast.clipDone"));
    await onResultNodeCreated?.(createdNodeId);
    return "completed";
  } catch (error) {
    const action = resolveVideoClipSubmitFailure({
      createdNodeId,
      assetUrlWritten,
    });
    if (action === "keep") {
      await writeCompletedResult(publicUrl);
      toast.warning(t?.("toast.assetRecordFailed"));
      await onResultNodeCreated?.(createdNodeId);
      return "kept_without_asset";
    }
    if (action === "remove-node-and-edge") {
      await rollbackNode();
      toast.error(resolveVideoClipErrorMessage(error, t));
      return "rolled_back";
    }
    throw error;
  } finally {
    endClipLock(sourceId, createdNodeId);
  }
}

/**
 * 视频节点本地剪辑：面板开关、入出点 / 播放头、确认后先落 pending 结果节点再裁切。
 */
export function useVideoClipTools({
  nodeId,
  nodeName: _nodeName,
  projectId,
  videoObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
}: UseVideoClipToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand, submitOperation } = useFlowContext();
  const sourceVideo = videoObjects[0];
  const duration = Number(sourceVideo?.duration) || 0;

  const [isVideoClipMode, setIsVideoClipMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [range, setRangeState] = useState<VideoClipRange>({ start: 0, end: 0 });
  const [playhead, setPlayheadState] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [filmstrip, setFilmstrip] = useState<VideoClipFilmstripFrame[]>([]);

  const isSubmittingRef = useRef(false);
  const filmstripRequestRef = useRef(0);
  const sourceIdentityRef = useRef<{ url: string; assetId?: string } | null>(null);

  const { getNodes, getEdges, fitView } = useReactFlow();
  const isClipLocked = useVideoClipLockStore((state) => state.isClipping(nodeId));

  const close = useCallback(() => {
    filmstripRequestRef.current += 1;
    sourceIdentityRef.current = null;
    setIsVideoClipMode(false);
    setIsPlaying(false);
    setFilmstrip([]);
    setPlayheadState(0);
    setRangeState({ start: 0, end: 0 });
  }, []);

  const open = useCallback(() => {
    if (isClipLocked || isSubmittingRef.current) {
      toast.error(tTools("toast.clipping"));
      return;
    }
    if (!sourceVideo?.url) {
      toast.error(tTools("toast.noVideo"));
      return;
    }
    if (!(duration >= VIDEO_CLIP_MIN_DURATION_SEC)) {
      toast.error(tTools("toast.durationUnavailable"));
      return;
    }
    sourceIdentityRef.current = {
      url: sourceVideo.url,
      assetId: sourceVideo.assetId,
    };
    const nextRange = resolveVideoClipDefaultRange(duration);
    setRangeState(nextRange);
    setPlayheadState(nextRange.start);
    setIsPlaying(false);
    setFilmstrip([]);
    setIsVideoClipMode(true);

    const requestId = filmstripRequestRef.current + 1;
    filmstripRequestRef.current = requestId;
    void extractVideoFilmstripCanvases(sourceVideo.url, duration).then((frames) => {
      if (filmstripRequestRef.current !== requestId) return;
      setFilmstrip(frames);
    });
  }, [duration, isClipLocked, sourceVideo, tTools]);

  useEffect(() => {
    if (!isVideoClipMode) return;
    const opened = sourceIdentityRef.current;
    if (!opened) return;
    if (sourceVideo?.url !== opened.url || sourceVideo?.assetId !== opened.assetId) {
      close();
    }
  }, [close, isVideoClipMode, sourceVideo?.assetId, sourceVideo?.url]);

  const setRange = useCallback(
    (start: number, end: number) => {
      setRangeState(clampVideoClipRange(duration, start, end));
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
      setIsPlaying(false);
      setPlayhead(time);
    },
    [setPlayhead],
  );

  const togglePlay = useCallback(() => {
    setIsPlaying((current) => !current);
  }, []);

  const submit = useCallback(async () => {
    if (isSubmittingRef.current) return;
    if (isClipLocked) {
      toast.error(tTools("toast.clipping"));
      return;
    }

    if (!isVideoClipWebCodecsSupported()) {
      toast.error(tTools("toast.clipUnsupported"));
      return;
    }
    const url = sourceVideo?.url;
    if (!url) {
      toast.error(tTools("toast.noVideo"));
      return;
    }
    if (!isVideoClipRangeValid(duration, range)) {
      return;
    }
    if (
      typeof sourceVideo.fileSize === "number" &&
      sourceVideo.fileSize >= VIDEO_CLIP_LARGE_FILE_BYTES
    ) {
      toast.warning(tTools("toast.largeFile"));
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      await orchestrateVideoClipSubmit({
        sourceId: nodeId,
        sourceUrl: url,
        range,
        duration,
        projectId,
        sourceAssetId: sourceVideo?.assetId,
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
        onResultNodeCreated: (createdId) => {
          close();
          window.setTimeout(() => {
            fitView({ nodes: [{ id: createdId }], padding: 0.2, duration: 300 });
          }, 100);
        },
      });
    } catch (error) {
      toast.error(resolveVideoClipErrorMessage(error, tTools));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [
    addNodeAfter,
    close,
    duration,
    fitView,
    getEdges,
    getNodes,
    isClipLocked,
    nodeId,
    projectId,
    range,
    setEdges,
    setNodes,
    sourceVideo,
    updateSingleNode,
    dispatchCommand,
    flushCommands,
    dropPendingForCreatedNodes,
    submitOperation,
  tTools]);

  return {
    isVideoClipMode,
    isSubmitting,
    isBusy: isSubmitting || isClipLocked,
    range,
    playhead,
    duration,
    isPlaying,
    filmstrip,
    open,
    close,
    setRange,
    setPlayhead,
    scrubTo,
    togglePlay,
    submit,
  };
}
