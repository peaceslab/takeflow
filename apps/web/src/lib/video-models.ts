import { loadChannelSettings } from "./settings-store";
import { findCatalogModel } from "./model-catalog";
import {
  resolveVideoSpec,
  rulesFor,
  modesFor,
  allowedResolutions,
  MINIMAX_H3_MODEL,
  type VideoResolution,
  type VideoRatio,
  type VideoDuration,
  type VideoLimits,
} from "@takeflow/models";
export {
  rulesFor,
  modesFor,
  allowedResolutions,
  videoConstraintError,
  billingLabels,
} from "@takeflow/models";
export {
  VIDEO_MODELS,
  MINIMAX_H3_MODEL,
  SEEDANCE_20_MODEL,
  SEEDANCE_25_MODEL,
  type VideoResolution,
  type VideoRatio,
  type VideoDuration,
  type VideoModelSpec,
} from "@takeflow/models";
import type { VideoCapabilityModeValue } from "@takeflow/models";
import {
  isVideoImageModeCompatible,
  inferVideoImageMode,
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
  videoCapabilities,
  videoImageModes,
  videoModeHasInputKind,
  videoMaxReferenceImages as capabilityMaxReferenceImages,
} from "@takeflow/models";

export {
  videoCapabilities,
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
  videoModeHasInputKind,
};

/** 视频生成模式；以 @takeflow/react 的能力表为唯一来源。 */
export type VideoGenerateMode = VideoCapabilityModeValue;

export type VideoGenParams = {
  model: string;
  channel: string;
  resolution: VideoResolution;
  ratio: VideoRatio;
  duration: VideoDuration;
  /** 用户上次选择的生成模式；和当前参考图数量不兼容时，提交前再按素材回落。 */
  mode?: VideoGenerateMode;
};

export const DEFAULT_VIDEO_PARAMS: VideoGenParams = {
  model: MINIMAX_H3_MODEL,
  channel: "manju",
  resolution: "768P",
  ratio: "16:9",
  duration: 5,
};

/** 参考图上限来自统一的能力表；可灵和 Sora 不能按 9 张通用壳提交。 */
export function videoMaxReferenceImages(id?: string, protocol?: string) {
  return capabilityMaxReferenceImages(id, protocol);
}

export function videoSupportsSoundToggle(protocol: string, modelId: string) {
  return videoCapabilities(modelId, protocol).supportsSoundToggle;
}

/** 能力表 → 画布模式配置：模式清单、槽位、上限全部由 @takeflow/react 下发。 */
export type VideoModeDescriptor = {
  value: VideoGenerateMode;
  label: string;
  description?: string;
  minImages?: number;
  maxImages?: number;
  minVideos?: number;
  maxVideos?: number;
  maxAudios?: number;
  supportsFirstLastFrame?: boolean;
  supportsVideoReference?: boolean;
  supportsAudioReference?: boolean;
  slots?: string[];
  mutex?: Array<[string, string]>;
};

export function videoModeConfigs(
  modelId?: string,
  protocol?: string,
  channel?: string,
  resolution?: string,
): VideoModeDescriptor[] {
  return modesFor(
    specForVideoModel(modelId, channel, undefined, protocol),
    resolution,
  ).map((mode) => ({
    value: mode.value,
    label: mode.label,
    description: mode.description,
    minImages: mode.minImages,
    maxImages: mode.maxImages,
    minVideos: mode.minVideos,
    maxVideos: mode.maxVideos,
    maxAudios: mode.maxAudios,
    supportsFirstLastFrame: mode.supportsFirstLastFrame,
    supportsVideoReference: mode.supportsVideoReference,
    supportsAudioReference: mode.supportsAudioReference,
    slots: mode.slots,
    mutex: mode.mutex,
  }));
}

export function specForVideoModel(
  id?: string,
  channel?: string,
  supplied?: VideoLimits,
  protocol?: string,
) {
  const model = id?.trim() || MINIMAX_H3_MODEL;
  const entry =
    channel && typeof window !== "undefined" && !supplied
      ? findCatalogModel(loadChannelSettings(), channel, model).model
      : undefined;
  return resolveVideoSpec({
    id: model,
    channel,
    title: entry?.name,
    protocol: protocol ?? entry?.protocol,
    catalog: entry?.videoCatalog,
    overrides: supplied ?? entry?.videoLimits,
  });
}

export function displayVideoModelName(id?: string) {
  return specForVideoModel(id).name;
}

export function videoResolutions(
  model: string,
  hasImages: boolean,
  channel?: string,
): VideoResolution[] {
  const spec = specForVideoModel(model, channel);
  return allowedResolutions(spec, { imageCount: hasImages ? 1 : 0 });
}

export function clampVideoDuration(
  value: unknown,
  allowed: readonly number[] = Array.from({ length: 12 }, (_, i) => i + 4),
): number {
  const list = allowed.length ? [...allowed] : [5];
  const fallback = list.includes(5) ? 5 : list[0];
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  if (list.includes(n)) return n;
  return list.reduce((best, item) =>
    Math.abs(item - n) < Math.abs(best - n) ? item : best,
  );
}

export function clampVideoParams(
  params: Partial<VideoGenParams> | undefined,
  options?: { hasImages?: boolean; limits?: VideoLimits },
): VideoGenParams {
  const spec = specForVideoModel(
    params?.model,
    params?.channel,
    options?.limits,
  );
  const allowed =
    options?.hasImages === false && spec.textResolutions?.length
      ? spec.textResolutions
      : spec.resolutions;
  const resolution =
    allowed.find(
      (value) =>
        value.toLowerCase() === String(params?.resolution).toLowerCase(),
    ) ?? spec.defaultResolution;
  const ratio = spec.ratios.includes(params?.ratio as VideoRatio)
    ? (params?.ratio as VideoRatio)
    : spec.defaultRatio;
  const effectiveResolution = allowed.includes(resolution)
    ? resolution
    : allowed[0];
  const rule = rulesFor(spec, effectiveResolution);
  return {
    model: spec.id,
    channel: params?.channel?.trim() || DEFAULT_VIDEO_PARAMS.channel,
    resolution: effectiveResolution,
    ratio,
    duration: clampVideoDuration(
      params?.duration ?? spec.defaultDuration,
      rule.durations,
    ),
    ...(parseVideoGenerateMode(params?.mode)
      ? { mode: parseVideoGenerateMode(params?.mode) }
      : {}),
  };
}

const VIDEO_GENERATE_MODES: readonly VideoGenerateMode[] = [
  "text-to-video",
  "image-to-video",
  "multi-image-reference",
  "video-to-video",
  "video-edit",
  "video-extend",
];

export function parseVideoGenerateMode(
  value: unknown,
): VideoGenerateMode | undefined {
  return typeof value === "string" &&
    (VIDEO_GENERATE_MODES as readonly string[]).includes(value)
    ? (value as VideoGenerateMode)
    : undefined;
}

/** 聊天参数栏只有图片数量，因此只暴露文字 / 图片三类模式。 */
export function videoGenerateModes(
  modelId?: string,
  protocol?: string,
): Array<{
  value: VideoGenerateMode;
  label: string;
  minImages: number;
  maxImages: number;
}> {
  return videoImageModes(modelId, protocol);
}

export function isVideoGenerateModeCompatible(
  mode: VideoGenerateMode,
  imageCount: number,
  modelId?: string,
  protocol?: string,
) {
  return isVideoImageModeCompatible(mode, imageCount, modelId, protocol);
}

export function inferVideoGenerateMode(
  imageCount: number,
  modelId?: string,
  protocol?: string,
): VideoGenerateMode {
  return inferVideoImageMode(imageCount, modelId, protocol);
}

/** 优先沿用用户上次选择；当前素材撑不住时，再按参考图数量给默认模式。 */
export function resolveVideoGenerateMode(
  preferred: unknown,
  imageCount: number,
  modelId?: string,
  protocol?: string,
): VideoGenerateMode {
  const mode = parseVideoGenerateMode(preferred);
  if (
    mode &&
    isVideoGenerateModeCompatible(mode, imageCount, modelId, protocol)
  )
    return mode;
  return inferVideoGenerateMode(imageCount, modelId, protocol);
}
