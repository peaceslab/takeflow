import type { VideoCapabilityModeValue } from "@takeflow/react/core";
import {
  isVideoImageModeCompatible,
  inferVideoImageMode,
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
  videoCapabilities,
  videoImageModes,
  videoModeHasInputKind,
  videoMaxReferenceImages as capabilityMaxReferenceImages,
} from "@takeflow/react/core";

export {
  videoCapabilities,
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
  videoModeHasInputKind,
};

export const MINIMAX_H3_MODEL = "minimax-h3";
export const SEEDANCE_20_MODEL = "seedance-2.0-guanfang";
export const SEEDANCE_25_MODEL = "seedance-2.5-guanfang";

export type VideoResolution = "768P" | "1080P" | "2K" | "4K" | "480p" | "720p" | "1080p";
export type VideoRatio = "21:9" | "16:9" | "4:3" | "1:1" | "3:4" | "9:16" | "adaptive";
export type VideoDuration = number;

export type VideoModelSpec = {
  id: string;
  name: string;
  resolutions: VideoResolution[];
  textResolutions?: VideoResolution[];
  ratios: VideoRatio[];
  durations: number[];
  defaultResolution: VideoResolution;
  defaultRatio: VideoRatio;
  defaultDuration: number;
  note: string;
};

const MINIMAX_RATIOS: VideoRatio[] = ["16:9", "9:16", "4:3", "3:4", "21:9", "1:1"];
const SEEDANCE_RATIOS: VideoRatio[] = ["16:9", "9:16", "4:3", "3:4", "21:9", "1:1", "adaptive"];

function seconds(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

export const VIDEO_MODELS: VideoModelSpec[] = [
  {
    id: MINIMAX_H3_MODEL,
    name: "MiniMax H3",
    resolutions: ["768P", "1080P", "2K", "4K"],
    textResolutions: ["768P", "1080P"],
    ratios: MINIMAX_RATIOS,
    durations: seconds(4, 15),
    defaultResolution: "768P",
    defaultRatio: "16:9",
    defaultDuration: 5,
    note: "文生仅 768P / 1080P。带参考图可用 2K / 4K。",
  },
  {
    id: SEEDANCE_20_MODEL,
    name: "Seedance 2.0",
    resolutions: ["480p", "720p", "1080p"],
    ratios: SEEDANCE_RATIOS,
    durations: seconds(4, 15),
    defaultResolution: "720p",
    defaultRatio: "16:9",
    defaultDuration: 5,
    note: "官方全规格。文生、参考图，480p / 720p / 1080p，4–15 秒。",
  },
  {
    id: SEEDANCE_25_MODEL,
    name: "Seedance 2.5",
    resolutions: ["480p", "720p", "1080p"],
    ratios: SEEDANCE_RATIOS,
    durations: seconds(4, 30),
    defaultResolution: "720p",
    defaultRatio: "16:9",
    defaultDuration: 5,
    note: "官方全规格。文生、参考图，480p / 720p / 1080p，4–30 秒。",
  },
];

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

type SpecRule = Partial<Omit<VideoModelSpec, "id" | "name">> & Pick<VideoModelSpec, "note">;

const FAST_480_720: VideoResolution[] = ["480p", "720p"];
const SEEDANCE_FULL: VideoResolution[] = ["480p", "720p", "1080p", "4K"];
const WAN_RATIOS: VideoRatio[] = ["16:9", "9:16", "4:3", "3:4", "1:1"];
const PORTRAIT_LANDSCAPE: VideoRatio[] = ["16:9", "9:16"];

/** 按模型名匹配官方参数范围，先匹配的优先。 */
const VIDEO_RULES: Array<[RegExp, SpecRule]> = [
  [
    /seedance[-_]?1/i,
    {
      ratios: SEEDANCE_RATIOS,
      durations: seconds(2, 12),
      note: "Seedance 1.x：480p / 720p / 1080p，2–12 秒，参考图按首帧 / 尾帧使用。",
    },
  ],
  [
    /(?:^|[-_./])sd[-_.]?2[-.](?:5|6).*(flash|fast|mini)/i,
    { resolutions: FAST_480_720, ratios: SEEDANCE_RATIOS, durations: seconds(4, 30), note: "Seedance 2.5 / 2.6 轻量版：480p / 720p，4–30 秒。" },
  ],
  [
    /(?:^|[-_./])sd[-_.]?2[-.](?:5|6)/i,
    { resolutions: SEEDANCE_FULL, ratios: SEEDANCE_RATIOS, durations: seconds(4, 30), note: "Seedance 2.5 / 2.6：480p–4K，4–30 秒，最多 30 张参考图。" },
  ],
  [
    /(?:^|[-_./])sd[-_.]?2.*(flash|fast|mini)/i,
    { resolutions: FAST_480_720, ratios: SEEDANCE_RATIOS, note: "Seedance 2.0 轻量版：480p / 720p，4–15 秒。" },
  ],
  [
    /(?:^|[-_./])sd[-_.]?2/i,
    { resolutions: SEEDANCE_FULL, ratios: SEEDANCE_RATIOS, note: "Seedance 2.0：480p–4K，4–15 秒，最多 9 张参考图。" },
  ],
  [
    /happywan|happy-wan/i,
    {
      resolutions: ["720p", "1080p"],
      ratios: WAN_RATIOS,
      durations: seconds(2, 45),
      note: "万相系：720P / 1080P，2–45 秒。文生只用文字，图生需要参考图。",
    },
  ],
  [
    /seedance[-_.]?2[-.](?:5|6).*(flash|fast|mini)/i,
    { resolutions: FAST_480_720, ratios: SEEDANCE_RATIOS, durations: seconds(4, 30), note: "Seedance 2.5 / 2.6 轻量版：480p / 720p，4–30 秒。" },
  ],
  [
    /seedance[-_.]?2[-.](?:5|6)/i,
    { resolutions: SEEDANCE_FULL, ratios: SEEDANCE_RATIOS, durations: seconds(4, 30), note: "Seedance 2.5 / 2.6：480p–4K，4–30 秒，最多 30 张参考图。" },
  ],
  [
    /seedance[-_.]?2.*(flash|fast|mini)/i,
    { resolutions: FAST_480_720, ratios: SEEDANCE_RATIOS, note: "Seedance 2.0 轻量版：480p / 720p，4–15 秒。" },
  ],
  [
    /seedance[-_.]?2/i,
    { resolutions: SEEDANCE_FULL, ratios: SEEDANCE_RATIOS, note: "Seedance 2.0：480p–4K，4–15 秒，最多 9 张参考图。" },
  ],
  [
    /minimax[-_]?h3/i,
    {
      resolutions: ["768P", "1080P", "2K", "4K"],
      textResolutions: ["768P", "1080P"],
      ratios: MINIMAX_RATIOS,
      durations: seconds(4, 15),
      note: "MiniMax H3：文生仅 768P / 1080P。带参考图可用 2K / 4K。",
    },
  ],
  [
    /kling-v3/i,
    {
      resolutions: ["720p", "1080p", "4K"],
      ratios: ["16:9", "9:16", "1:1"],
      durations: seconds(3, 15),
      note: "可灵 3.0：720p 标准 / 1080p 专家 / 4K，3–15 秒，两张图按首尾帧。",
    },
  ],
  [
    /kling/i,
    {
      resolutions: ["720p", "1080p"],
      ratios: ["16:9", "9:16", "1:1"],
      durations: [5, 10],
      note: "可灵：720p 标准 / 1080p 专家，5 或 10 秒。",
    },
  ],
  [
    /wan2\.[6-9]|wan[3-9]/i,
    {
      resolutions: ["720p", "1080p"],
      ratios: WAN_RATIOS,
      durations: seconds(2, 15),
      note: "万相 2.6+：720P / 1080P，2–15 秒。t2v 只用文字，i2v 需要首帧图。",
    },
  ],
  [
    /^wanx?\d/i,
    {
      ratios: WAN_RATIOS,
      durations: [5, 10],
      note: "万相：480P / 720P / 1080P，5 或 10 秒。t2v 只用文字，i2v 需要首帧图。",
    },
  ],
  [
    /gemini-omni|veo/i,
    {
      resolutions: ["720p", "1080p", "4K"],
      ratios: PORTRAIT_LANDSCAPE,
      durations: seconds(3, 15),
      note: "Gemini Omni：720p / 1080p / 4K，3–15 秒，横屏或竖屏。",
    },
  ],
  [
    /sora/i,
    {
      resolutions: ["720p", "1080p"],
      ratios: PORTRAIT_LANDSCAPE,
      durations: [4, 8, 12],
      note: "Sora：720p / 1080p，4 / 8 / 12 秒，最多一张参考图。",
    },
  ],
];

/** 没有内置参数表的模型按通用范围提交，由渠道自己校验。 */
function genericVideoSpec(id: string): VideoModelSpec {
  const rule = VIDEO_RULES.find(([pattern]) => pattern.test(id))?.[1];
  const resolutions = rule?.resolutions || ["480p", "720p", "1080p"];
  return {
    id,
    name: id,
    resolutions,
    textResolutions: rule?.textResolutions,
    ratios: rule?.ratios || SEEDANCE_RATIOS.filter((item) => item !== "adaptive"),
    durations: rule?.durations || seconds(4, 15),
    defaultResolution: rule?.defaultResolution || (resolutions.includes("720p") ? "720p" : resolutions[0]),
    defaultRatio: rule?.defaultRatio || "16:9",
    defaultDuration: rule?.defaultDuration || 5,
    note: rule?.note || "未内置参数表，按通用范围提交，由渠道校验。",
  };
}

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

export function videoModeConfigs(modelId?: string, protocol?: string): VideoModeDescriptor[] {
  return videoCapabilities(modelId, protocol).modes.map((mode) => ({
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

export function specForVideoModel(id?: string) {
  const model = id?.trim();
  if (!model) return VIDEO_MODELS[0];
  return VIDEO_MODELS.find((item) => item.id === model) || genericVideoSpec(model);
}

export function displayVideoModelName(id?: string) {
  return specForVideoModel(id).name;
}

export function videoResolutions(model: string, hasImages: boolean): VideoResolution[] {
  const spec = specForVideoModel(model);
  if (!hasImages && spec.textResolutions?.length) return spec.textResolutions;
  return spec.resolutions;
}

export function clampVideoDuration(value: unknown, allowed: readonly number[] = seconds(4, 15)): number {
  const list = allowed.length ? [...allowed] : [5];
  const fallback = list.includes(5) ? 5 : list[0];
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  if (list.includes(n)) return n;
  return list.reduce((best, item) => (Math.abs(item - n) < Math.abs(best - n) ? item : best));
}

export function clampVideoParams(
  params: Partial<VideoGenParams> | undefined,
  options?: { hasImages?: boolean },
): VideoGenParams {
  const spec = specForVideoModel(params?.model);
  const allowed = videoResolutions(spec.id, options?.hasImages !== false);
  const resolution = allowed.includes(params?.resolution as VideoResolution)
    ? (params?.resolution as VideoResolution)
    : spec.defaultResolution;
  const ratio = spec.ratios.includes(params?.ratio as VideoRatio)
    ? (params?.ratio as VideoRatio)
    : spec.defaultRatio;
  return {
    model: spec.id,
    channel: params?.channel?.trim() || DEFAULT_VIDEO_PARAMS.channel,
    resolution: allowed.includes(resolution) ? resolution : allowed[0],
    ratio,
    duration: clampVideoDuration(params?.duration ?? spec.defaultDuration, spec.durations),
    ...(parseVideoGenerateMode(params?.mode) ? { mode: parseVideoGenerateMode(params?.mode) } : {}),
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

export function parseVideoGenerateMode(value: unknown): VideoGenerateMode | undefined {
  return typeof value === "string" && (VIDEO_GENERATE_MODES as readonly string[]).includes(value)
    ? (value as VideoGenerateMode)
    : undefined;
}

/** 聊天参数栏只有图片数量，因此只暴露文字 / 图片三类模式。 */
export function videoGenerateModes(modelId?: string, protocol?: string): Array<{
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
  if (mode && isVideoGenerateModeCompatible(mode, imageCount, modelId, protocol)) return mode;
  return inferVideoGenerateMode(imageCount, modelId, protocol);
}
