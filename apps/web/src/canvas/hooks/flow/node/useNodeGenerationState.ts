"use client";

import { useMemo } from "react";
import type { Node } from "@xyflow/react";
import type { PredecessorNodeData } from "@canvas/lib/flow/predecessor";
import { processPredecessorData } from "@canvas/lib/predecessor.utils";
import { usePredecessorInputs } from "@canvas/hooks/flow/usePredecessorInputs";
import { isWan30VideoProvider } from "@canvas/lib/flow/wan30VideoLimits";
import { canGenerateTextNode } from "@canvas/lib/flow/textNodeCredits";

type SavedOrder = {
  predecessorImageOrder?: unknown;
  predecessorVideoOrder?: unknown;
  predecessorAudioOrder?: unknown;
  predecessorImageNodeOrder?: unknown;
  predecessorVideoNodeOrder?: unknown;
  predecessorAudioNodeOrder?: unknown;
};

type CommonResult<TMedia extends Record<string, unknown>> = {
  allInputs: PredecessorNodeData[];
  completedInputs: PredecessorNodeData[];
  hasInputs: boolean;
  hasUnfinished: boolean;
  mediaData: TMedia;
  canGenerate: boolean;
};

export type NodeGenerationState =
  | (CommonResult<{
      images: string[];
      videos: string[];
      imageNodeIds: string[];
      videoNodeIds: string[];
    }> & {
      kind: "image";
      autoMode: "text-to-image" | "image-to-image";
    })
  | (CommonResult<{
      images: string[];
      videos: string[];
      audios: string[];
      imageNodeIds: string[];
      videoNodeIds: string[];
      audioNodeIds: string[];
      videoDurations: Record<string, number>;
      audioDurations: Record<string, number>;
    }> & {
      kind: "video";
      connectedImageCount: number;
      connectedVideoCount: number;
    })
  | (CommonResult<{ audios: string[]; audioNodeIds: string[] }> & {
      kind: "audio";
      autoMode: "voice-clone" | "text-to-audio";
      hasTextPredecessor: boolean;
    })
  | (CommonResult<{
      images: string[];
      videos: string[];
      audios: string[];
      imageNodeIds: string[];
      videoNodeIds: string[];
      audioNodeIds: string[];
    }> & {
      kind: "text";
    });

export type UseNodeGenerationStateParams =
  | {
      kind: "image";
      nodeId: string;
      prompt: string;
      /** 已选「/」指令标签时，允许正文为空也可生成（模板由服务端拼接） */
      slashTagLabel?: string | null;
      data?: SavedOrder;
      getNodes: () => Node[];
    }
  | {
      kind: "video";
      nodeId: string;
      prompt: string;
      data?: SavedOrder;
      getNodes: () => Node[];
      videoMode: string;
      /** 当前视频提供商 id（用于百度对口型 P：无参考音频时需口播文案） */
      providerId?: string;
      /** 当前模式的参考视频能力（由能力表槽位派生；未知时放行，与图片参考一致） */
      supportsVideoReference?: boolean;
      /** 当前模式的参考音频能力（由能力表槽位派生；未知时放行，与图片参考一致） */
      supportsAudioReference?: boolean;
    }
  | {
      kind: "audio";
      nodeId: string;
      prompt: string;
      data?: SavedOrder;
      getNodes: () => Node[];
    }
  | {
      kind: "text";
      nodeId: string;
      prompt: string;
      data?: SavedOrder;
      getNodes: () => Node[];
    };

function normalizeSavedOrder(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function hasCompletedText(inputs: PredecessorNodeData[]) {
  return inputs.some((i) => i.nodeType === "textNode");
}

function hasCompletedImage(inputs: PredecessorNodeData[]) {
  return inputs.some(
    (i) => i.nodeType === "imageNode" || i.nodeType === "uploadNode" || i.nodeType === "processedImageNode",
  );
}

function hasAnyImage(inputs: PredecessorNodeData[]) {
  return inputs.some(
    (i) => i.nodeType === "imageNode" || i.nodeType === "uploadNode" || i.nodeType === "processedImageNode",
  );
}

function isUploadVideoInput(
  input: PredecessorNodeData,
  getNodes: () => Node[],
): boolean {
  if (input.nodeType !== "uploadNode") return false;
  const node = getNodes().find((n) => n.id === input.nodeId);
  return node?.data?.uploadedFileType === "video";
}

export function useNodeGenerationState(
  params: Extract<UseNodeGenerationStateParams, { kind: "image" }>,
): Extract<NodeGenerationState, { kind: "image" }>;
export function useNodeGenerationState(
  params: Extract<UseNodeGenerationStateParams, { kind: "video" }>,
): Extract<NodeGenerationState, { kind: "video" }>;
export function useNodeGenerationState(
  params: Extract<UseNodeGenerationStateParams, { kind: "audio" }>,
): Extract<NodeGenerationState, { kind: "audio" }>;
export function useNodeGenerationState(
  params: Extract<UseNodeGenerationStateParams, { kind: "text" }>,
): Extract<NodeGenerationState, { kind: "text" }>;
export function useNodeGenerationState(params: UseNodeGenerationStateParams): NodeGenerationState {
  const predecessorInputs = usePredecessorInputs(params.nodeId);

  return useMemo(() => {
    const { allInputs, completedInputs } = predecessorInputs;
    const hasUnfinished = allInputs.some(
      (input) =>
        input.status === "pending" || input.status === "processing" || input.status === "queued",
    );

    if (params.kind === "audio") {
      const { audios, audioNodeIds } = processPredecessorData(completedInputs, {
        collectImages: false,
        collectVideos: false,
        collectAudios: true,
        getNodes: params.getNodes,
        audioOrder: normalizeSavedOrder(params.data?.predecessorAudioOrder),
        audioNodeOrder: normalizeSavedOrder(params.data?.predecessorAudioNodeOrder),
      });

      const hasTextPredecessor = hasCompletedText(completedInputs);
      const hasCompletedAudioPredecessor = audios.length > 0;
      const autoMode: "voice-clone" | "text-to-audio" = hasCompletedAudioPredecessor
        ? "voice-clone"
        : "text-to-audio";

      const hasPrompt = !!(params.prompt.trim() || hasTextPredecessor);
      const canGenerate = autoMode === "voice-clone" ? hasCompletedAudioPredecessor && hasPrompt : hasPrompt;

      return {
        kind: "audio",
        allInputs,
        completedInputs,
        hasInputs: allInputs.length > 0,
        hasUnfinished,
        canGenerate,
        hasTextPredecessor,
        autoMode,
        mediaData: { audios, audioNodeIds },
      };
    }

    const { images, videos, audios, imageNodeIds, videoNodeIds, audioNodeIds, videoDurations, audioDurations } =
      processPredecessorData(completedInputs, {
      collectImages: true,
      // 图片 / 视频 / 音频统一用「模式没有明确说不支持就收」：能力未知时不拦，提交前再校验。
      collectVideos:
        (params.kind === "video" && params.supportsVideoReference !== false) ||
        params.kind === "text",
      collectAudios:
        (params.kind === "video" && params.supportsAudioReference !== false) ||
        params.kind === "text",
      getNodes: params.getNodes,
      imageOrder: normalizeSavedOrder("data" in params ? params.data?.predecessorImageOrder : undefined),
      videoOrder: normalizeSavedOrder("data" in params ? params.data?.predecessorVideoOrder : undefined),
      audioOrder: normalizeSavedOrder("data" in params ? params.data?.predecessorAudioOrder : undefined),
      imageNodeOrder: normalizeSavedOrder("data" in params ? params.data?.predecessorImageNodeOrder : undefined),
      videoNodeOrder: normalizeSavedOrder("data" in params ? params.data?.predecessorVideoNodeOrder : undefined),
      audioNodeOrder: normalizeSavedOrder("data" in params ? params.data?.predecessorAudioNodeOrder : undefined),
    });

    const orderedMedia = {
      images,
      videos,
      audios,
      imageNodeIds,
      videoNodeIds,
      audioNodeIds,
    };

    if (params.kind === "image") {
      const autoMode: "text-to-image" | "image-to-image" = hasAnyImage(allInputs)
        ? "image-to-image"
        : "text-to-image";

      const hasSlashCommand = !!(
        params.slashTagLabel != null && String(params.slashTagLabel).trim() !== ""
      );

      const canGenerate =
        autoMode === "text-to-image"
          ? !!(
              params.prompt.trim() ||
              hasCompletedText(completedInputs) ||
              hasSlashCommand
            )
          : hasCompletedImage(completedInputs);

      return {
        kind: "image",
        allInputs,
        completedInputs,
        hasInputs: allInputs.length > 0,
        hasUnfinished,
        autoMode,
        canGenerate,
        mediaData: orderedMedia,
      };
    }

    if (params.kind === "video") {
      const connectedImageCount = allInputs.filter(
        (i) => i.nodeType === "imageNode" || i.nodeType === "uploadNode" || i.nodeType === "processedImageNode",
      ).length;

      const connectedVideoCount = allInputs.filter(
        (i) =>
          i.nodeType === "videoNode" ||
          i.nodeType === "processedVideoNode" ||
          isUploadVideoInput(i, params.getNodes),
      ).length;

      const canGenerate = (() => {
        const hasTextPredecessor = hasCompletedText(completedInputs);
        const hasImagePredecessor = hasCompletedImage(completedInputs);
        const hasVideoPredecessor = orderedMedia.videos.length > 0;
        const hasPrompt = !!(params.prompt.trim() || hasTextPredecessor);

        const videoMode = params.videoMode;
        if (videoMode === "text-to-video") {
          return hasPrompt;
        }
        if (videoMode === "image-to-video") {
          return hasImagePredecessor;
        }
        if (videoMode === "multi-image-reference") {
          // Seedance 2.5 等：可仅参考音频（无图）
          return hasImagePredecessor || orderedMedia.audios.length > 0;
        }
        if (videoMode === "video-to-video") {
          const hasAudioPredecessor = orderedMedia.audios.length > 0;
          if (params.providerId === "baidu-lipsync-p" && !hasAudioPredecessor) {
            return hasPrompt;
          }
          if (isWan30VideoProvider(params.providerId)) {
            return (
              hasImagePredecessor ||
              hasVideoPredecessor ||
              hasAudioPredecessor
            );
          }
          if (!hasVideoPredecessor) return false;
          return true;
        }
        return false;
      })();

      return {
        kind: "video",
        allInputs,
        completedInputs,
        hasInputs: allInputs.length > 0,
        hasUnfinished,
        connectedImageCount,
        connectedVideoCount,
        canGenerate,
        mediaData: { ...orderedMedia, videoDurations, audioDurations },
      };
    }

    // text：本地 prompt、前置文本，或已完成的前置媒体（看图生成 / 视频音频参考）
    const canGenerate = canGenerateTextNode({
      prompt: params.prompt,
      hasCompletedTextPredecessor: hasCompletedText(completedInputs),
      hasCompletedImage: images.length > 0,
      hasCompletedVideo: videos.length > 0,
      hasCompletedAudio: audios.length > 0,
    });
    return {
      kind: "text",
      allInputs,
      completedInputs,
      hasInputs: allInputs.length > 0,
      hasUnfinished,
      canGenerate,
      mediaData: orderedMedia,
    };
  }, [predecessorInputs, params]);
}
