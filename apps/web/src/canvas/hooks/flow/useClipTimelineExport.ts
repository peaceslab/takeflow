"use client";

import { bindCanvasTools, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";

import { useLayoutEffect, useCallback, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { createUpdateSingleNode } from "@canvas/hooks/flow/node/useMediaNodeActions";
import { buildVideoClipAssetPayload } from "@canvas/hooks/flow/node/useVideoClipTools";
import {
  useFlowAddNodeFromContext,
  withToolCause,
} from "@canvas/hooks/flow/useFlowAddNode";
import { createAsset } from "@canvas/lib/api/assets";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { timelineDuration, type ClipTimelineSegment } from "@canvas/lib/flow/clipTimeline";
import { clipTimelineLabel } from "@canvas/lib/flow/constants";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { flushToolCreatedNodes, patchToolNodeData } from "@canvas/lib/flow/toolTaskBind";
import {
  VIDEO_CLIP_LARGE_FILE_BYTES,
  VIDEO_CLIP_RESULT_NODE_TYPE,
  createVideoClipResultNodeData,
  isVideoClipWebCodecsSupported,
} from "@canvas/lib/flow/videoClip";
import { useVideoClipLockStore } from "@canvas/stores/videoClipLockStore";
import {
  CLIP_TIMELINE_UNSUPPORTED_MESSAGE,
  concatClipTimeline,
} from "@canvas/lib/media/concatVideoMediabunny";
import { downloadVideoClipSourceBlob } from "@canvas/lib/media/trimVideoMediabunny";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import { downloadSingleFile } from "@canvas/lib/download";
import { triggerDownload } from "@canvas/lib/utils";

const SOURCE_UNUSABLE_MESSAGE = "无法使用";
const LARGE_FILE_MESSAGE = "视频文件较大，剪辑可能需要较长时间";
const DOWNLOAD_TOAST_ID = "clip-timeline-download";

type UseClipTimelineExportParams = {
  nodeId: string;
  getSegments: () => ClipTimelineSegment[];
};

function sourceDownloadName(url: string, used: Map<string, number>): string {
  let base = "片段.mp4";
  try {
    const path = new URL(url).pathname.split("/").pop() ?? "";
    const decoded = decodeURIComponent(path.split("?")[0]);
    if (/\.(mp4|mov|webm|m4v)$/i.test(decoded)) base = decoded;
  } catch {
    base = "片段.mp4";
  }
  const count = (used.get(base) ?? 0) + 1;
  used.set(base, count);
  if (count === 1) return base;
  const dot = base.lastIndexOf(".");
  return `${base.slice(0, dot)}-${count}${base.slice(dot)}`;
}

async function uploadMergedVideo(
  blob: Blob,
  fileName: string,
): Promise<{ publicUrl: string }> {
  const mimeType = blob.type || "video/mp4";
  const file = new File([blob], fileName, { type: mimeType });
  const { url, headers, publicUrl } = await getOssUploadUrl(fileName, mimeType);
  await uploadToOss(file, url, headers);
  return { publicUrl };
}

export async function downloadClipTimelineOriginals(
  segments: ClipTimelineSegment[],
  deps?: {
    downloadOne?: (url: string, fileName: string) => Promise<void>;
    onSourceUnusable?: () => void;
  },
): Promise<{ saved: boolean; failed: boolean }> {
  const downloadOne =
    deps?.downloadOne ??
    ((url: string, fileName: string) =>
      downloadSingleFile(url, fileName, { notify: false }));
  const onSourceUnusable =
    deps?.onSourceUnusable ?? (() => toast.error(SOURCE_UNUSABLE_MESSAGE));

  const used = new Map<string, number>();
  let saved = 0;
  let failed = false;
  for (const segment of segments) {
    const fileName = sourceDownloadName(segment.sourceUrl, used);
    try {
      await downloadOne(segment.sourceUrl, fileName);
      saved += 1;
    } catch {
      failed = true;
    }
  }

  if (failed) onSourceUnusable();
  return { saved: saved > 0, failed };
}

function downloadWithLargeFileWarning(
  tTools?: CanvasToolsT,
): (url: string) => Promise<Blob> {
  let warned = false;
  return async (url: string) => {
    const blob = await downloadVideoClipSourceBlob(url);
    if (!warned && blob.size >= VIDEO_CLIP_LARGE_FILE_BYTES) {
      warned = true;
      toast.warning(tTools ? tTools("toast.largeFile") : LARGE_FILE_MESSAGE);
    }
    return blob;
  };
}

export type OrchestrateClipTimelineExportParams = {
  sourceId: string;
  segments: ClipTimelineSegment[];
  projectId?: string;
  addNodeAfter: (
    nodeId: string,
    nodeType: typeof VIDEO_CLIP_RESULT_NODE_TYPE,
    options: { data: Record<string, unknown> },
  ) => { nodeId: string } | undefined;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  setEdges: (updater: (edges: Edge[]) => Edge[]) => void;
  updateSingleNode: (
    nodeId: string,
    updater: (node: Node) => Node,
  ) => (nodes: Node[]) => Node[];
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  dispatchCommand?: (action: CanvasAction) => void;
  beginClipLock?: (sourceId: string, resultId: string) => boolean;
  endClipLock?: (sourceId: string, resultId: string) => void;
  isWebCodecsSupported?: () => boolean;
  concat?: (segments: ClipTimelineSegment[]) => Promise<Blob>;
  uploadMerged?: (blob: Blob, fileName: string) => Promise<{ publicUrl: string }>;
  createAssetRecord?: (
    payload: ReturnType<typeof buildVideoClipAssetPayload>,
  ) => Promise<{ id: string }>;
  resultNodeName?: string;
  tTools?: CanvasToolsT;
};

export async function orchestrateClipTimelineExport({
  sourceId,
  segments,
  projectId,
  addNodeAfter,
  getNodes,
  getEdges,
  setNodes,
  setEdges,
  updateSingleNode,
  flushCommands,
  dropPendingForCreatedNodes,
  dispatchCommand,
  beginClipLock = (lockSourceId, resultId) =>
    useVideoClipLockStore.getState().begin(lockSourceId, resultId),
  endClipLock = (lockSourceId, resultId) =>
    useVideoClipLockStore.getState().end(lockSourceId, resultId),
  isWebCodecsSupported = isVideoClipWebCodecsSupported,
  tTools = (key) => key,
  concat = (nextSegments) =>
    concatClipTimeline(nextSegments, {
      download: downloadWithLargeFileWarning(tTools),
    }),
  uploadMerged = uploadMergedVideo,
  createAssetRecord = (payload) => createAsset(payload),
  resultNodeName = clipTimelineLabel("result"),
}: OrchestrateClipTimelineExportParams): Promise<"completed" | "failed" | "aborted"> {
  if (segments.length === 0) return "aborted";
  if (!isWebCodecsSupported()) {
    toast.error(tTools("toast.clipUnsupported"));
    return "aborted";
  }

  const duration = timelineDuration(segments);
  const added = addNodeAfter(sourceId, VIDEO_CLIP_RESULT_NODE_TYPE, {
    data: createVideoClipResultNodeData(resultNodeName, {
      trimStart: 0,
      trimEnd: duration,
      duration,
      source: "clip-timeline",
    }),
  });
  if (!added) {
    toast.error(tTools("toast.noResultNode"));
    return "aborted";
  }

  const createdNodeId = added.nodeId;
  const markFailed = (error: string) => {
    patchToolNodeData({
      dispatchCommand,
      projectId,
      nodeId: createdNodeId,
      data: { status: "failed", error },
      setNodes,
      updateSingleNode,
    });
  };

  // 必须在任何 await 之前上锁。flush 会让出事件循环，结果节点此时就会挂载；
  // 没有 clipParams 的 pending 刷新后不会被当成过期剪辑。
  if (!beginClipLock(sourceId, createdNodeId)) {
    markFailed(tTools("toast.clipStartFailed"));
    toast.error(tTools("toast.clipStartFailed"));
    return "failed";
  }

  try {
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
    if (!flushed) {
      if (getNodes().some((node) => node.id === createdNodeId)) {
        markFailed(tTools("toast.saveFailed"));
      }
      return "failed";
    }

    let blob: Blob;
    try {
      blob = await concat(segments);
    } catch (error) {
      const unsupported =
        error instanceof Error &&
        error.message === CLIP_TIMELINE_UNSUPPORTED_MESSAGE;
      const message = unsupported
        ? tTools("toast.clipUnsupported")
        : tTools("toast.clipUnusable");
      markFailed(message);
      toast.error(message);
      return "failed";
    }

    try {
      const fileName = `clip_timeline_${Date.now()}.mp4`;
      const uploaded = await uploadMerged(blob, fileName);
      let assetId: string | undefined;
      try {
        const asset = await createAssetRecord(
          buildVideoClipAssetPayload({
            fileName,
            publicUrl: uploaded.publicUrl,
            fileSize: blob.size,
            projectId,
            sourceNodeType: VIDEO_CLIP_RESULT_NODE_TYPE,
          }),
        );
        assetId = asset.id;
      } catch {
        toast.warning(tTools("toast.assetRecordFailed"));
      }
      patchToolNodeData({
        dispatchCommand,
        projectId,
        nodeId: createdNodeId,
        data: {
          status: "completed",
          result: serializeMediaResult([
            {
              url: uploaded.publicUrl,
              ...(assetId ? { assetId } : {}),
              duration,
            },
          ]),
        },
        setNodes,
        updateSingleNode,
      });
      return "completed";
    } catch {
      markFailed(tTools("toast.exportFailed"));
      toast.error(tTools("toast.exportFailed"));
      return "failed";
    }
  } finally {
    endClipLock(sourceId, createdNodeId);
  }
}

export function useClipTimelineExport({
  nodeId,
  getSegments,
}: UseClipTimelineExportParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const {
    projectId,
    isReadOnly,
    flushCommands,
    dropPendingForCreatedNodes,
    dispatchCommand,
  } = useFlowContext();
  const { addNodeAfter } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const { getNodes, getEdges, setNodes, setEdges } = useReactFlow();
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const t = useTranslations("clipTimeline");
  const getSegmentsRef = useRef(getSegments);
  useLayoutEffect(() => {
    getSegmentsRef.current = getSegments;
  }, [getSegments]);

  const runExclusive = useCallback(async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const downloadOriginals = useCallback(() => {
    void runExclusive(async () => {
      if (isReadOnly) return;
      const segments = getSegmentsRef.current();
      if (segments.length === 0) return;
      toast.loading(tTools("toast.downloading"), { id: DOWNLOAD_TOAST_ID });
      try {
        const result = await downloadClipTimelineOriginals(segments, {
          onSourceUnusable: () => {},
        });
        if (!result.saved) {
          toast.error(tTools("toast.clipUnusable"), { id: DOWNLOAD_TOAST_ID });
          return;
        }
        if (result.failed) {
          toast.warning(tTools("toast.downloadPartial"), { id: DOWNLOAD_TOAST_ID });
          return;
        }
        toast.success(tTools("toast.downloadOk"), { id: DOWNLOAD_TOAST_ID });
      } catch {
        toast.error(tTools("toast.downloadFailed"), { id: DOWNLOAD_TOAST_ID });
      }
    });
  }, [isReadOnly, runExclusive, tTools]);

  const downloadMerged = useCallback(() => {
    void runExclusive(async () => {
      if (isReadOnly) return;
      const segments = getSegmentsRef.current();
      if (segments.length === 0) return;
      if (!isVideoClipWebCodecsSupported()) {
        toast.error(tTools("toast.clipUnsupported"));
        return;
      }
      toast.loading(tTools("toast.downloading"), { id: DOWNLOAD_TOAST_ID });
      try {
        const blob = await concatClipTimeline(segments, {
          download: downloadWithLargeFileWarning(tTools),
        });
        triggerDownload(blob, t("mergedFile"));
        toast.success(tTools("toast.downloadOk"), { id: DOWNLOAD_TOAST_ID });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : SOURCE_UNUSABLE_MESSAGE;
        toast.error(
          message === CLIP_TIMELINE_UNSUPPORTED_MESSAGE
            ? tTools("toast.clipUnsupported")
            : tTools("toast.clipUnusable"),
          { id: DOWNLOAD_TOAST_ID },
        );
      }
    });
  }, [isReadOnly, runExclusive, t, tTools]);

  const exportToCanvas = useCallback(() => {
    void runExclusive(async () => {
      if (isReadOnly) return;
      await orchestrateClipTimelineExport({
        resultNodeName: t("result"),
        sourceId: nodeId,
        segments: getSegmentsRef.current(),
        projectId,
        addNodeAfter: toolAddNodeAfter,
        getNodes,
        getEdges,
        setNodes,
        setEdges,
        updateSingleNode,
        flushCommands,
        dropPendingForCreatedNodes,
        dispatchCommand,
        tTools,
      });
    });
  }, [
    dispatchCommand,
    dropPendingForCreatedNodes,
    flushCommands,
    getEdges,
    getNodes,
    isReadOnly,
    nodeId,
    projectId,
    runExclusive,
    setEdges,
    setNodes,
    t,
    tTools,
    toolAddNodeAfter,
    updateSingleNode,
  ]);

  return { busy, downloadOriginals, downloadMerged, exportToCanvas };
}
