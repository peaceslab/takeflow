import {
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
} from "@takeflow/react/core";

import type { VideoModeConfig } from "@canvas/types/api";

type VideoModeCompatibilityConfig = Pick<
  VideoModeConfig,
  | "value"
  | "minImages"
  | "maxImages"
  | "minVideos"
  | "maxVideos"
  | "maxAudios"
  | "supportsFirstLastFrame"
  | "supportsVideoReference"
  | "supportsAudioReference"
>;

type VideoModeInputCounts = {
  imageCount: number;
  videoCount: number;
  audioCount: number;
};

type VideoInputMediaKind = "image" | "video" | "audio";

type HorizontalModeWheelInput = {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
  deltaX: number;
  deltaY: number;
};

type ModeItemCenteredScrollInput = {
  containerWidth: number;
  scrollWidth: number;
  itemOffsetLeft: number;
  itemWidth: number;
};

export function resolveVideoModeSelectorLayout(
  modeCount: number,
): "equal" | "scroll" {
  return modeCount >= 4 ? "scroll" : "equal";
}

/**
 * 生成模式横滑：触控板横向、纵向滚轮都转成横滑，并拦住外层弹窗抢滚动。
 * 已溢出时即使滑到尽头也 preventDefault，避免属性弹窗跟着滚。
 */
export function resolveHorizontalModeWheel({
  scrollLeft,
  scrollWidth,
  clientWidth,
  deltaX,
  deltaY,
}: HorizontalModeWheelInput): {
  nextScrollLeft: number;
  shouldPreventDefault: boolean;
} {
  const maxScrollLeft = Math.max(0, scrollWidth - clientWidth);
  if (maxScrollLeft <= 0) {
    return {
      nextScrollLeft: scrollLeft,
      shouldPreventDefault: false,
    };
  }

  const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
  const nextScrollLeft = Math.min(
    maxScrollLeft,
    Math.max(0, scrollLeft + delta),
  );

  return {
    nextScrollLeft,
    shouldPreventDefault: delta !== 0,
  };
}

export function resolveModeItemCenteredScrollLeft({
  containerWidth,
  scrollWidth,
  itemOffsetLeft,
  itemWidth,
}: ModeItemCenteredScrollInput): number {
  const maxScrollLeft = Math.max(0, scrollWidth - containerWidth);
  const centeredScrollLeft =
    itemOffsetLeft + itemWidth / 2 - containerWidth / 2;

  return Math.min(maxScrollLeft, Math.max(0, centeredScrollLeft));
}

/** 初次展开/选项列表变化瞬间对齐；用户点选后平滑滚到中间。 */
export function resolveChipCenterScrollBehavior({
  hasLaidOut,
  listChanged,
  previousActiveKey,
  nextActiveKey,
  reduceMotion = false,
}: {
  hasLaidOut: boolean;
  listChanged: boolean;
  previousActiveKey?: string;
  nextActiveKey?: string;
  reduceMotion?: boolean;
}): ScrollBehavior {
  if (
    hasLaidOut &&
    !listChanged &&
    !reduceMotion &&
    previousActiveKey !== undefined &&
    nextActiveKey !== undefined &&
    previousActiveKey !== nextActiveKey
  ) {
    return "smooth";
  }

  return "auto";
}

export function resolveConnectedVideoInputCounts(
  inputs: readonly { nodeId: string; nodeType: string }[],
  resolveUploadKind: (nodeId: string) => VideoInputMediaKind | null,
): VideoModeInputCounts {
  const counts: VideoModeInputCounts = {
    imageCount: 0,
    videoCount: 0,
    audioCount: 0,
  };

  for (const input of inputs) {
    const kind =
      input.nodeType === "imageNode" || input.nodeType === "processedImageNode"
        ? "image"
        : input.nodeType === "videoNode" || input.nodeType === "processedVideoNode"
          ? "video"
          : input.nodeType === "audioNode" ||
              input.nodeType === "processedAudioNode"
            ? "audio"
            : input.nodeType === "uploadNode"
              ? resolveUploadKind(input.nodeId)
              : null;

    if (kind === "image") counts.imageCount += 1;
    if (kind === "video") counts.videoCount += 1;
    if (kind === "audio") counts.audioCount += 1;
  }

  return counts;
}

export function resolveVideoInputCounts(media?: {
  images?: readonly unknown[];
  videos?: readonly unknown[];
  audios?: readonly unknown[];
}): VideoModeInputCounts {
  return {
    imageCount: media?.images?.length ?? 0,
    videoCount: media?.videos?.length ?? 0,
    audioCount: media?.audios?.length ?? 0,
  };
}

export function isVideoEditMode(mode?: string): boolean {
  return mode === "video-edit";
}

export function isVideoExtendMode(mode?: string): boolean {
  return mode === "video-extend";
}

const VIDEO_EXTEND_PROMPT_PATTERN = /延长|延续|续写/;

export function videoExtendPromptHasDirection(prompt: string): boolean {
  return VIDEO_EXTEND_PROMPT_PATTERN.test(prompt);
}

/** duration=-1 时按官方上限预估，避免把哨兵值送进 token 公式 */
export const VIDEO_EXTEND_SMART_BILLING_SECONDS = 30;

export function shouldShowVideoAspectRatioIcon(
  mode: string | undefined,
  aspectRatio: string | undefined,
): boolean {
  return !isVideoEditMode(mode) && !isVideoExtendMode(mode) && Boolean(aspectRatio);
}

export function resolveVideoRequestSettings(
  mode: string | undefined,
  aspectRatio: string,
  duration: number,
): { aspectRatio: string; duration: number } {
  if (isVideoEditMode(mode)) {
    return { aspectRatio: "adaptive", duration: -1 };
  }
  if (isVideoExtendMode(mode)) {
    return { aspectRatio: "adaptive", duration };
  }

  return { aspectRatio, duration };
}

export function resolveVideoEditBillingOutputDuration(
  mode: string | undefined,
  inputVideoDuration: number,
  inputVideoDurations?: number[],
  expectedVideoCount?: number,
): number | undefined {
  if (!isVideoEditMode(mode)) {
    return undefined;
  }

  const clipDurations =
    inputVideoDurations?.filter(
      (duration) => Number.isFinite(duration) && duration > 0,
    ) ?? [];
  if (
    expectedVideoCount !== undefined &&
    (expectedVideoCount <= 0 || clipDurations.length !== expectedVideoCount)
  ) {
    return undefined;
  }
  return clipDurations.length > 0
    ? Math.max(...clipDurations)
    : inputVideoDuration;
}

export function resolveVideoExtendBillingOutputDuration(
  mode: string | undefined,
  duration: number | undefined,
): number | undefined {
  if (!isVideoExtendMode(mode)) return undefined;
  if (duration === -1) return VIDEO_EXTEND_SMART_BILLING_SECONDS;
  if (typeof duration === "number" && Number.isFinite(duration) && duration > 0) {
    return duration;
  }
  return undefined;
}

/** 兼容判定与模式挑选都收敛到 @takeflow/react 的能力表，这里只保留画布侧的类型别名。 */
export function isVideoModeCompatible(
  mode: VideoModeCompatibilityConfig,
  counts: VideoModeInputCounts,
): boolean {
  return isVideoCapabilityModeCompatible(mode, counts);
}

/**
 * 在当前连线兼容的模式里做选择：先保住用户/上次习惯，再按素材给默认值。
 * 两张图且没有视频、音频时，默认首尾帧；有参考视频时默认参考生。
 */
export function pickCompatibleVideoMode(
  modes: readonly VideoModeCompatibilityConfig[],
  counts: VideoModeInputCounts,
  preferred?: string,
): string | undefined {
  return pickCompatibleVideoCapabilityMode(modes, counts, preferred);
}
