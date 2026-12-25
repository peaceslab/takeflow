"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { createAsset } from "@canvas/lib/api/assets";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import {
  VIDEO_FRAME_CAPTURE_RESULT_NODE_TYPE,
  canCaptureCurrentFrameFromVideo,
  captureFrameBlobFromVideoElement,
  createVideoFrameCaptureNodeData,
  videoFrameCaptureNodeName,
  type VideoFrameCaptureMode,
} from "@canvas/lib/flow/videoFrameCapture";
import { captureVideoFrameWithMediabunny } from "@canvas/lib/media/captureVideoFrameMediabunny";
import { serializeMediaResult } from "@canvas/lib/result-parser";

const capturingNodeIds = new Set<string>();

export type UseVideoFrameCaptureParams = {
  nodeId: string;
  videoUrl: string | undefined;
  sourceAssetIds: string[];
  projectId?: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  addNodeAfter: (
    nodeId: string,
    nodeType: typeof VIDEO_FRAME_CAPTURE_RESULT_NODE_TYPE,
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
};

export function useVideoFrameCapture({
  nodeId,
  videoUrl,
  sourceAssetIds,
  projectId,
  videoRef,
  addNodeAfter,
}: UseVideoFrameCaptureParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isCapturing, setIsCapturing] = useState(false);
  const capturingRef = useRef(false);

  const capture = useCallback(
    async (mode: VideoFrameCaptureMode) => {
      if (capturingRef.current || capturingNodeIds.has(nodeId)) return;
      if (!videoUrl) {
        toast.error(tTools("toast.captureNoVideo"));
        return;
      }

      capturingRef.current = true;
      capturingNodeIds.add(nodeId);
      setIsCapturing(true);
      const toastId = `video-frame-capture-${nodeId}`;
      toast.loading(tTools("toast.captureWorking"), { id: toastId });

      try {
        let blob: Blob | null = null;

        if (mode === "current") {
          const video = videoRef.current;
          if (!video || !canCaptureCurrentFrameFromVideo(video)) {
            toast.error(tTools("toast.captureCurrent"), {
              id: toastId,
            });
            return;
          }
          const wasPlaying = !video.paused;
          try {
            try {
              blob = await captureFrameBlobFromVideoElement(video);
            } catch {
              blob = null;
            }
            if (!blob) {
              blob = await captureVideoFrameWithMediabunny({
                url: videoUrl,
                mode: "current",
                currentTime: video.currentTime,
              });
            }
          } finally {
            if (wasPlaying) {
              void video.play().catch(() => {});
            }
          }
        } else {
          try {
            blob = await captureVideoFrameWithMediabunny({
              url: videoUrl,
              mode,
            });
          } catch (error) {
            if (
              error instanceof Error &&
              error.message === "VIDEO_FRAME_CAPTURE_DURATION_UNAVAILABLE"
            ) {
              toast.error(tTools("toast.captureLast"), {
                id: toastId,
              });
              return;
            }
            throw error;
          }
        }

        if (!blob) {
          toast.error(tTools("toast.captureFailed"), { id: toastId });
          return;
        }

        const fileName = `frame-${mode}-${Date.now()}.jpg`;
        const file = new File([blob], fileName, { type: "image/jpeg" });
        const { url, headers, publicUrl } = await getOssUploadUrl(
          fileName,
          "image/jpeg",
        );
        await uploadToOss(file, url, headers);

        const asset = await createAsset({
          file_name: fileName,
          oss_url: publicUrl,
          file_size: file.size,
          file_type: "image",
          project_id: projectId !== "new" ? projectId : undefined,
          source_node_type: VIDEO_FRAME_CAPTURE_RESULT_NODE_TYPE,
          input_asset_ids: sourceAssetIds.length > 0 ? sourceAssetIds : undefined,
        });

        const result = serializeMediaResult([
          { url: publicUrl, assetId: asset?.id },
        ]);
        const added = addNodeAfter(nodeId, VIDEO_FRAME_CAPTURE_RESULT_NODE_TYPE, {
          data: createVideoFrameCaptureNodeData(
            videoFrameCaptureNodeName(mode, tTools),
            result,
          ),
        });
        if (!added) {
          toast.error(tTools("toast.noResultNode"), { id: toastId });
          return;
        }

        toast.success(tTools("toast.captureOk"), { id: toastId });
      } catch (error) {
        console.error("[videoFrameCapture] failed", error);
        toast.error(tTools("toast.captureFailed"), { id: toastId });
      } finally {
        capturingRef.current = false;
        capturingNodeIds.delete(nodeId);
        setIsCapturing(false);
      }
    },
    [
      addNodeAfter,
      nodeId,
      projectId,
      sourceAssetIds,
      videoRef,
      videoUrl,
    tTools],
  );

  return { capture, isCapturing };
}
