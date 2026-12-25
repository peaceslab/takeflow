import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import {
  excludeNodeFromFlowGraph,
  resolveSubtitleEraseSubmitFailure,
} from "@canvas/lib/flow/subtitleErase";

export type VideoEnhanceToolVersion = "standard" | "professional";
export type VideoEnhanceScene = "common" | "ugc" | "short_series" | "aigc" | "old_film";
export type VideoEnhanceStyle = "hd" | "natural";
export type VideoEnhanceResolution = "720p" | "1080p" | "2k" | "4k" | "8k";
export type VideoEnhanceOutputTier = VideoEnhanceResolution;
export type VideoEnhanceResolutionPreset = "keep" | VideoEnhanceResolution;
export type VideoEnhanceResolutionTab = "preset" | "limit";
export type VideoEnhanceFpsPreset = "keep" | 24 | 25 | 30 | 50 | 60 | 120;
export type VideoEnhanceFpsProbeStatus = "idle" | "loading" | "ready" | "failed";
export type VideoEnhanceBitrateLevel = "low" | "medium" | "high";
export type VideoEnhanceBitrateTab = "level" | "exact";
export type VideoEnhanceBitDepth = 8 | 10 | 12 | 16;

export interface VideoEnhanceDraft {
  toolVersion: VideoEnhanceToolVersion;
  scene?: VideoEnhanceScene;
  enhanceStyle: VideoEnhanceStyle;
  resolutionTab: VideoEnhanceResolutionTab;
  resolutionPreset: VideoEnhanceResolutionPreset;
  resolutionLimit?: number;
  fpsPreset: VideoEnhanceFpsPreset;
  bitrateTab: VideoEnhanceBitrateTab;
  bitrateLevel: VideoEnhanceBitrateLevel;
  bitrate?: number;
  bitDepth: VideoEnhanceBitDepth;
}

export interface VideoEnhanceSourceInfo {
  duration: number;
  width: number;
  height: number;
  fps: number | null;
}

export interface VideoEnhanceSubmitBody {
  toolVersion: VideoEnhanceToolVersion;
  scene?: VideoEnhanceScene;
  enhanceStyle: VideoEnhanceStyle;
  resolution?: VideoEnhanceResolution;
  resolutionLimit?: number;
  fps?: number;
  bitrateLevel?: VideoEnhanceBitrateLevel;
  bitrate?: number;
  bitDepth?: VideoEnhanceBitDepth;
}

export const VIDEO_ENHANCE_RESULT_NODE_TYPE = "processedVideoNode" as const;

export const DEFAULT_VIDEO_ENHANCE_DRAFT: VideoEnhanceDraft = {
  toolVersion: "standard",
  scene: "common",
  enhanceStyle: "hd",
  resolutionTab: "preset",
  resolutionPreset: "keep",
  fpsPreset: "keep",
  bitrateTab: "level",
  bitrateLevel: "medium",
  bitDepth: 8,
};

const RESOLUTION_SHORT_EDGE_MAP: Record<VideoEnhanceResolution, number> = {
  "720p": 720,
  "1080p": 1080,
  "2k": 1440,
  "4k": 2160,
  "8k": 4320,
};

type FpsBucket = "lte30" | "gt30_lte60" | "gt60_lte120";

const VIDEO_ENHANCE_COEFFICIENTS: Record<
  VideoEnhanceToolVersion,
  Record<VideoEnhanceOutputTier, Record<FpsBucket, number>>
> = {
  standard: {
    "720p": { lte30: 1, gt30_lte60: 2, gt60_lte120: 4 },
    "1080p": { lte30: 2, gt30_lte60: 4, gt60_lte120: 8 },
    "2k": { lte30: 4, gt30_lte60: 8, gt60_lte120: 16 },
    "4k": { lte30: 8, gt30_lte60: 16, gt60_lte120: 32 },
    "8k": { lte30: 32, gt30_lte60: 64, gt60_lte120: 128 },
  },
  professional: {
    "720p": { lte30: 10, gt30_lte60: 20, gt60_lte120: 40 },
    "1080p": { lte30: 20, gt30_lte60: 40, gt60_lte120: 80 },
    "2k": { lte30: 40, gt30_lte60: 80, gt60_lte120: 160 },
    "4k": { lte30: 80, gt30_lte60: 160, gt60_lte120: 320 },
    "8k": { lte30: 320, gt30_lte60: 640, gt60_lte120: 1280 },
  },
};

const INPUT_SHORT_EDGE_MIN = 360;
const INPUT_SHORT_EDGE_MAX = 1440;
const INPUT_LONG_EDGE_MIN = 360;
const INPUT_LONG_EDGE_MAX = 2560;
const RESOLUTION_LIMIT_MIN = 128;
const RESOLUTION_LIMIT_MAX = 4320;
const BITRATE_MIN = 10;
const BITRATE_MAX = 150000;
const FPS_PRESET_SNAP_TOLERANCE = 0.5;
const VIDEO_ENHANCE_FPS_PRESETS = [24, 25, 30, 50, 60, 120] as const;
const BIT_DEPTH_16_MAX_DURATION_SEC = 40;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function snapVideoEnhanceFpsToPreset(fps: number): number {
  if (!isFiniteNumber(fps) || fps <= 0) {
    return fps;
  }
  let nearest: number = VIDEO_ENHANCE_FPS_PRESETS[0];
  let bestDelta = Math.abs(fps - nearest);
  for (const preset of VIDEO_ENHANCE_FPS_PRESETS) {
    const delta = Math.abs(fps - preset);
    if (delta < bestDelta) {
      bestDelta = delta;
      nearest = preset;
    }
  }
  return bestDelta <= FPS_PRESET_SNAP_TOLERANCE ? nearest : fps;
}

function resolveVideoEnhanceFpsBucket(fps: number): FpsBucket {
  const billed = snapVideoEnhanceFpsToPreset(fps);
  if (billed <= 30) {
    return "lte30";
  }
  if (billed <= 60) {
    return "gt30_lte60";
  }
  return "gt60_lte120";
}

export function createVideoEnhanceResultNodeData(t?: CanvasToolsT) {
  return {
    name: canvasText(t, "names.enhance", "画质增强结果"),
    status: "pending" as const,
  };
}

export function applyVideoEnhanceToolVersion(
  draft: VideoEnhanceDraft,
  toolVersion: VideoEnhanceToolVersion,
): VideoEnhanceDraft {
  if (toolVersion === "professional") {
    return { ...draft, toolVersion, scene: undefined };
  }
  return { ...draft, toolVersion, scene: draft.scene ?? "common", bitDepth: 8 };
}

export function applyVideoEnhanceResolutionTab(
  draft: VideoEnhanceDraft,
  resolutionTab: VideoEnhanceResolutionTab,
): VideoEnhanceDraft {
  if (resolutionTab === "preset") {
    return { ...draft, resolutionTab, resolutionLimit: undefined };
  }
  return { ...draft, resolutionTab, resolutionPreset: "keep" };
}

export function applyVideoEnhanceFpsProbeFailure(
  draft: VideoEnhanceDraft,
): VideoEnhanceDraft {
  return { ...draft, fpsPreset: "keep" };
}

export function isVideoEnhanceInputWithinLimit(width: number, height: number): boolean {
  if (!isFiniteNumber(width) || !isFiniteNumber(height)) {
    return false;
  }
  const shortEdge = Math.min(width, height);
  const longEdge = Math.max(width, height);
  return (
    shortEdge >= INPUT_SHORT_EDGE_MIN &&
    shortEdge <= INPUT_SHORT_EDGE_MAX &&
    longEdge >= INPUT_LONG_EDGE_MIN &&
    longEdge <= INPUT_LONG_EDGE_MAX
  );
}

export function resolveVideoEnhanceInputLimitMessage(
  width: number,
  height: number,
  t?: CanvasToolsT,
): string | null {
  if (isVideoEnhanceInputWithinLimit(width, height)) {
    return null;
  }
  if (!isFiniteNumber(width) || !isFiniteNumber(height) || !(width > 0) || !(height > 0)) {
    return null;
  }
  const shortEdge = Math.min(width, height);
  const longEdge = Math.max(width, height);
  if (shortEdge > INPUT_SHORT_EDGE_MAX || longEdge > INPUT_LONG_EDGE_MAX) {
    return canvasText(
      t,
      "enhance.overLimit",
      `源片为 ${width}×${height}，超过服务上限（长边 ${INPUT_LONG_EDGE_MAX}、短边 ${INPUT_SHORT_EDGE_MAX}），无法增强。请使用 2K 及以下视频。`,
      {
        width,
        height,
        longMax: INPUT_LONG_EDGE_MAX,
        shortMax: INPUT_SHORT_EDGE_MAX,
      },
    );
  }
  return canvasText(
    t,
    "enhance.underLimit",
    `源片为 ${width}×${height}，低于服务下限（长边 ${INPUT_LONG_EDGE_MIN}、短边 ${INPUT_SHORT_EDGE_MIN}），无法增强。`,
    {
      width,
      height,
      longMin: INPUT_LONG_EDGE_MIN,
      shortMin: INPUT_SHORT_EDGE_MIN,
    },
  );
}

export function resolveVideoEnhanceResolutionPresetDisabled(
  preset: VideoEnhanceResolutionPreset,
  sourceShortEdge: number,
): boolean {
  if (preset === "keep") {
    return false;
  }
  if (!isFiniteNumber(sourceShortEdge) || !(sourceShortEdge > 0)) {
    return true;
  }
  return RESOLUTION_SHORT_EDGE_MAP[preset] < sourceShortEdge;
}

export function resolveVideoEnhanceFpsPresetDisabled(
  preset: VideoEnhanceFpsPreset,
  sourceFps: number | null,
): boolean {
  if (preset === "keep") {
    return false;
  }
  if (!isFiniteNumber(sourceFps)) {
    return true;
  }
  return preset < snapVideoEnhanceFpsToPreset(sourceFps);
}

export function shouldOmitFps(
  preset: VideoEnhanceFpsPreset,
  sourceFps: number | null,
): boolean {
  if (preset === "keep") {
    return true;
  }
  return isFiniteNumber(sourceFps) && preset === snapVideoEnhanceFpsToPreset(sourceFps);
}

export function shouldOmitResolution(
  preset: VideoEnhanceResolutionPreset,
  sourceShortEdge: number,
): boolean {
  if (preset === "keep") {
    return true;
  }
  return RESOLUTION_SHORT_EDGE_MAP[preset] === sourceShortEdge;
}

export function resolveVideoEnhanceOutputShortEdge(
  params: { resolution?: VideoEnhanceResolution; resolutionLimit?: number },
  source: { width: number; height: number },
): number {
  if (params.resolutionLimit !== undefined) {
    return params.resolutionLimit;
  }
  if (params.resolution !== undefined) {
    return RESOLUTION_SHORT_EDGE_MAP[params.resolution];
  }
  return Math.min(source.width, source.height);
}

export function resolveVideoEnhanceOutputTier(shortEdge: number): VideoEnhanceOutputTier {
  if (shortEdge <= 720) {
    return "720p";
  }
  if (shortEdge <= 1080) {
    return "1080p";
  }
  if (shortEdge <= 1440) {
    return "2k";
  }
  if (shortEdge <= 2160) {
    return "4k";
  }
  return "8k";
}

export function resolveVideoEnhanceCoefficient(
  version: VideoEnhanceToolVersion,
  tier: VideoEnhanceOutputTier,
  fps: number,
): number {
  const bucket = resolveVideoEnhanceFpsBucket(fps);
  return VIDEO_ENHANCE_COEFFICIENTS[version][tier][bucket];
}

export function estimateVideoEnhanceCreditsCents(
  durationSec: number,
  creditsPerUnit: number,
  coefficient: number,
): number {
  if (!(durationSec > 0) || !(creditsPerUnit > 0) || !(coefficient > 0)) {
    throw new Error("invalid video enhance billing inputs");
  }
  return Math.ceil((durationSec / 60) * creditsPerUnit * coefficient);
}

export function buildVideoEnhanceSubmitBody(
  draft: VideoEnhanceDraft,
  source: VideoEnhanceSourceInfo,
): VideoEnhanceSubmitBody {
  const body: VideoEnhanceSubmitBody = {
    toolVersion: draft.toolVersion,
    enhanceStyle: draft.enhanceStyle,
  };

  if (draft.toolVersion === "standard" && draft.scene !== undefined) {
    body.scene = draft.scene;
  }

  const sourceShortEdge = Math.min(source.width, source.height);

  if (draft.resolutionTab === "limit") {
    if (isFiniteNumber(draft.resolutionLimit)) {
      body.resolutionLimit = draft.resolutionLimit;
    }
  } else if (
    draft.resolutionPreset !== "keep" &&
    !shouldOmitResolution(draft.resolutionPreset, sourceShortEdge)
  ) {
    body.resolution = draft.resolutionPreset;
  }

  if (draft.fpsPreset !== "keep" && !shouldOmitFps(draft.fpsPreset, source.fps)) {
    body.fps = draft.fpsPreset;
  }

  const omitBitrateFields = draft.toolVersion === "professional" && draft.bitDepth === 16;
  if (!omitBitrateFields) {
    if (draft.bitrateTab === "exact" && isFiniteNumber(draft.bitrate)) {
      body.bitrate = draft.bitrate;
    } else {
      body.bitrateLevel = draft.bitrateLevel;
    }
  }

  if (draft.toolVersion === "professional") {
    body.bitDepth = draft.bitDepth;
  }

  return body;
}

export function resolveVideoEnhanceBillingFps(
  draft: VideoEnhanceDraft,
  sourceFps: number | null,
): number | null {
  if (draft.fpsPreset === "keep") {
    return sourceFps;
  }
  return draft.fpsPreset;
}

export function resolveVideoEnhanceCoefficientForDraft(
  draft: VideoEnhanceDraft,
  source: VideoEnhanceSourceInfo,
): number | null {
  const fps = resolveVideoEnhanceBillingFps(draft, source.fps);
  if (!isFiniteNumber(fps) || fps <= 0) {
    return null;
  }
  if (!(source.width > 0) || !(source.height > 0)) {
    return null;
  }
  const body = buildVideoEnhanceSubmitBody(draft, source);
  const shortEdge = resolveVideoEnhanceOutputShortEdge(body, source);
  const tier = resolveVideoEnhanceOutputTier(shortEdge);
  return resolveVideoEnhanceCoefficient(draft.toolVersion, tier, fps);
}

export function resolveVideoEnhanceCreditsPlaceholder(context: {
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

function resolveVideoEnhancePricingBlockReason(_context: {
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  draft: VideoEnhanceDraft;
  source: VideoEnhanceSourceInfo;
  t?: CanvasToolsT;
}): string | null {
  return null;
}

export function resolveVideoEnhanceSubmitBlockReason(context: {
  isSubmitting?: boolean;
  fpsProbeStatus?: VideoEnhanceFpsProbeStatus;
  draft: VideoEnhanceDraft;
  source: VideoEnhanceSourceInfo;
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

  if (!(context.source.width > 0) || !(context.source.height > 0)) {
    return canvasText(context.t, "toast.videoNotReady", "视频尚未加载完成，请稍候");
  }

  const limitMessage = resolveVideoEnhanceInputLimitMessage(
    context.source.width,
    context.source.height,
    context.t,
  );
  if (limitMessage) {
    return limitMessage;
  }

  if (context.draft.toolVersion === "professional" && context.draft.bitDepth === 16) {
    if (
      !isFiniteNumber(context.source.duration) ||
      context.source.duration > BIT_DEPTH_16_MAX_DURATION_SEC
    ) {
      return canvasText(
        context.t,
        "enhance.bit16",
        `16bit 色深仅支持时长不超过 ${BIT_DEPTH_16_MAX_DURATION_SEC} 秒的视频`,
        { seconds: BIT_DEPTH_16_MAX_DURATION_SEC },
      );
    }
  }

  const sourceShortEdge = Math.min(context.source.width, context.source.height);
  if (
    context.draft.resolutionTab === "preset" &&
    resolveVideoEnhanceResolutionPresetDisabled(
      context.draft.resolutionPreset,
      sourceShortEdge,
    )
  ) {
    return canvasText(context.t, "enhance.presetTooSmall", "不能选择低于源片短边的分辨率档");
  }

  if (context.draft.resolutionTab === "limit") {
    const limit = context.draft.resolutionLimit;
    if (!isFiniteNumber(limit) || limit < RESOLUTION_LIMIT_MIN || limit > RESOLUTION_LIMIT_MAX) {
      return canvasText(
        context.t,
        "enhance.shortEdgeRange",
        `输出短边需在 ${RESOLUTION_LIMIT_MIN}-${RESOLUTION_LIMIT_MAX} 之间`,
        { min: RESOLUTION_LIMIT_MIN, max: RESOLUTION_LIMIT_MAX },
      );
    }
    if (limit < sourceShortEdge) {
      return canvasText(context.t, "enhance.shortEdgeSource", "输出短边不能低于源片短边");
    }
  }

  if (
    resolveVideoEnhanceFpsPresetDisabled(context.draft.fpsPreset, context.source.fps)
  ) {
    return canvasText(context.t, "enhance.fpsTooLow", "不能选择低于源片帧率的档位");
  }

  const omitBitrateFields =
    context.draft.toolVersion === "professional" && context.draft.bitDepth === 16;
  if (context.draft.bitrateTab === "exact" && !omitBitrateFields) {
    const bitrate = context.draft.bitrate;
    if (!isFiniteNumber(bitrate) || bitrate < BITRATE_MIN || bitrate > BITRATE_MAX) {
      return canvasText(
        context.t,
        "enhance.bitrateRange",
        `精确码率需在 ${BITRATE_MIN}-${BITRATE_MAX} 之间`,
        { min: BITRATE_MIN, max: BITRATE_MAX },
      );
    }
  }

  return resolveVideoEnhancePricingBlockReason({
    estimatedCreditsCents: context.estimatedCreditsCents,
    pricingPending: context.pricingPending,
    pricingError: context.pricingError,
    draft: context.draft,
    source: context.source,
    t: context.t,
  });
}

export interface VideoEnhanceNodeChrome {
  showEntry: boolean;
  showNodeToolbar: boolean;
  showOperationPanel: boolean;
  showResizer: boolean;
}

export function resolveVideoEnhanceNodeChrome(context: {
  selected: boolean;
  showSingle: boolean;
  isReadOnly: boolean;
  hasVideo: boolean;
  isVideoEnhanceMode: boolean;
}): VideoEnhanceNodeChrome {
  if (context.isVideoEnhanceMode) {
    return {
      showEntry: false,
      showNodeToolbar: false,
      showOperationPanel: false,
      showResizer: false,
    };
  }
  const showNodeToolbar = context.showSingle && !context.isReadOnly && context.hasVideo;
  return {
    showEntry: showNodeToolbar,
    showNodeToolbar,
    showOperationPanel: context.showSingle,
    showResizer: context.selected && !context.isReadOnly,
  };
}

export const resolveVideoEnhanceSubmitFailure = resolveSubtitleEraseSubmitFailure;
export { excludeNodeFromFlowGraph };
