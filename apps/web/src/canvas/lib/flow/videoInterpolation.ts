import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import {
  excludeNodeFromFlowGraph,
  resolveSubtitleEraseSubmitFailure,
} from "@canvas/lib/flow/subtitleErase";

export const VIDEO_INTERPOLATION_FPS_CHIPS = [24, 25, 30, 50, 60, 120] as const;
export const VIDEO_INTERPOLATION_RESULT_NODE_TYPE = "processedVideoNode" as const;
export const FPS_MIN = 15;
export const FPS_MAX = 120;

export type VideoInterpolationFpsChip = (typeof VIDEO_INTERPOLATION_FPS_CHIPS)[number];
export type VideoInterpolationOutputTier = "720p" | "1080p" | "2k" | "4k";
export type VideoInterpolationFpsProbeStatus = "idle" | "loading" | "ready" | "failed";

export interface VideoInterpolationDraft {
  targetFps: number;
}

export interface VideoInterpolationSourceInfo {
  duration: number;
  width: number;
  height: number;
  fps: number | null;
}

export interface VideoInterpolationSubmitBody {
  sourceAssetId?: string;
  sourceVideoUrl?: string;
  sourceDuration?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  sourceFps?: number | null;
  fps: number;
  projectId?: string;
  nodeId: string;
  sourceNodeId: string;
}

export const DEFAULT_VIDEO_INTERPOLATION_DRAFT: VideoInterpolationDraft = {
  targetFps: 30,
};

const SHORT_EDGE_4K_MAX = 2160;

type FpsBucket = "lte30" | "gt30_lte60" | "gt60_lte120";

const VIDEO_INTERPOLATION_COEFFICIENTS: Record<
  VideoInterpolationOutputTier,
  Record<FpsBucket, number>
> = {
  "720p": { lte30: 1, gt30_lte60: 2, gt60_lte120: 4 },
  "1080p": { lte30: 2, gt30_lte60: 4, gt60_lte120: 8 },
  "2k": { lte30: 4, gt30_lte60: 8, gt60_lte120: 16 },
  "4k": { lte30: 8, gt30_lte60: 16, gt60_lte120: 32 },
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function resolveVideoInterpolationFpsBucket(fps: number): FpsBucket {
  if (fps <= 30) {
    return "lte30";
  }
  if (fps <= 60) {
    return "gt30_lte60";
  }
  return "gt60_lte120";
}

export function minInterpolationFps(sourceFps: number): number {
  return Math.floor(sourceFps) + 1;
}

export function clampInterpolationFps(raw: number, sourceFps: number): number {
  const minFps = minInterpolationFps(sourceFps);
  const integer = Math.round(raw);
  // 源已达 120fps 时区间为空，不要把目标往下夹成 120 充作合法值
  if (minFps > FPS_MAX) {
    return minFps;
  }
  return Math.min(FPS_MAX, Math.max(FPS_MIN, minFps, integer));
}

export function defaultInterpolationFps(sourceFps: number): number {
  const nextChip = VIDEO_INTERPOLATION_FPS_CHIPS.find((chip) => chip > sourceFps);
  if (nextChip !== undefined) {
    return nextChip;
  }
  return Math.min(minInterpolationFps(sourceFps), FPS_MAX);
}

export function isInterpolationChipDisabled(chip: number, sourceFps: number): boolean {
  return chip <= sourceFps;
}

export function isFpsOverFourTimesSource(targetFps: number, sourceFps: number): boolean {
  return targetFps > sourceFps * 4;
}

export function resolveVideoInterpolationOutputTier(
  width: number,
  height: number,
): VideoInterpolationOutputTier | null {
  if (!isFiniteNumber(width) || !isFiniteNumber(height) || width <= 0 || height <= 0) {
    return null;
  }
  const shortEdge = Math.min(width, height);
  if (shortEdge <= 720) {
    return "720p";
  }
  if (shortEdge <= 1080) {
    return "1080p";
  }
  if (shortEdge <= 1440) {
    return "2k";
  }
  if (shortEdge <= SHORT_EDGE_4K_MAX) {
    return "4k";
  }
  return null;
}

export function resolveVideoInterpolationCoefficient(
  tier: VideoInterpolationOutputTier,
  fps: number,
): number {
  return VIDEO_INTERPOLATION_COEFFICIENTS[tier][resolveVideoInterpolationFpsBucket(fps)];
}

export function createVideoInterpolationResultNodeData(t?: CanvasToolsT) {
  return {
    name: canvasText(t, "names.interpolation", "视频插帧结果"),
    status: "pending" as const,
  };
}

export function resolveVideoInterpolationBlockMessage(context: {
  fpsProbeStatus?: VideoInterpolationFpsProbeStatus;
  source: VideoInterpolationSourceInfo;
  isSubmitting?: boolean;
  t?: CanvasToolsT;
}): string | null {
  if (context.fpsProbeStatus === "failed") {
    return canvasText(context.t, "interpolation.noFps", "无法读取原片帧率，暂不能插帧。");
  }

  const { width, height, fps } = context.source;
  if (!(width > 0) || !(height > 0)) {
    return canvasText(context.t, "interpolation.noSize", "无法读取视频分辨率，暂不能插帧。");
  }

  if (resolveVideoInterpolationOutputTier(width, height) === null) {
    return canvasText(
      context.t,
      "interpolation.over4k",
      `源片为 ${width}×${height}，超出插帧计费上限（4K），无法提交。`,
      { width, height },
    );
  }

  if (isFiniteNumber(fps) && (fps >= FPS_MAX || minInterpolationFps(fps) > FPS_MAX)) {
    return canvasText(context.t, "interpolation.already120", "源片已是 120fps，无法再插帧。");
  }

  return null;
}

export function resolveVideoInterpolationCreditsPlaceholder(context: {
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  t?: CanvasToolsT;
}): string {
  if (context.estimatedCreditsCents !== null) {
    return "";
  }
  if (context.pricingError) return canvasText(context.t, "toast.pricingFailed", "定价失败");
  if (context.pricingPending) return canvasText(context.t, "toast.pricingLoadingShort", "定价加载中");
  return canvasText(context.t, "activity.summary.empty", "—");
}

export function resolveVideoInterpolationSubmitBlockReason(context: {
  isSubmitting?: boolean;
  fpsProbeStatus?: VideoInterpolationFpsProbeStatus;
  source: VideoInterpolationSourceInfo;
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  t?: CanvasToolsT;
}): string | null {
  if (context.isSubmitting) {
    return canvasText(context.t, "toast.submitting", "提交中...");
  }

  if (context.fpsProbeStatus === "loading" || context.fpsProbeStatus === "idle") {
    return canvasText(context.t, "toast.readingFps", "正在读取源片帧率，请稍候");
  }

  const blockMessage = resolveVideoInterpolationBlockMessage({
    fpsProbeStatus: context.fpsProbeStatus,
    source: context.source,
    t: context.t,
  });
  if (blockMessage) {
    return blockMessage;
  }

  return null;
}

export function buildVideoInterpolationSubmitBody(
  draft: VideoInterpolationDraft,
  source: VideoInterpolationSourceInfo,
  ids: {
    sourceAssetId?: string;
    sourceVideoUrl?: string;
    projectId?: string;
    nodeId: string;
    sourceNodeId: string;
  },
): VideoInterpolationSubmitBody {
  const body: VideoInterpolationSubmitBody = {
    fps: Math.round(draft.targetFps),
    nodeId: ids.nodeId,
    sourceNodeId: ids.sourceNodeId,
    sourceDuration: source.duration,
    sourceWidth: source.width,
    sourceHeight: source.height,
    sourceFps: source.fps,
  };

  if (ids.sourceAssetId !== undefined) {
    body.sourceAssetId = ids.sourceAssetId;
  }
  if (ids.sourceVideoUrl !== undefined) {
    body.sourceVideoUrl = ids.sourceVideoUrl;
  }
  if (ids.projectId !== undefined) {
    body.projectId = ids.projectId;
  }

  return body;
}

export const resolveVideoInterpolationSubmitFailure = resolveSubtitleEraseSubmitFailure;
export { excludeNodeFromFlowGraph };
