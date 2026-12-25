/**
 * 画布「新建节点继承上一次有效生成配置」
 *
 * 仅前端、仅 localStorage。按节点类型分别记忆用户最近一次「有效生成配置」，
 * 在新建同类型空节点时作为候选默认值种入 data；provider / settings / 前置依赖的
 * 兼容性校验完全交给既有逻辑（各节点初始化 effect + NodeOperationPanel 的
 * provider 自动修正 effect + VideoNode 自动选择/付费解锁降级 effect）完成。
 *
 * 核心原则：缓存只能作为「候选默认值」，匹配不上时就像没有缓存一样，
 * 按当前已有默认逻辑创建新节点。
 *
 * 只保存生成相关配置字段，绝不保存 prompt / name / result / status / task_id /
 * error / 位置 / 尺寸 / 前置媒体顺序 等内容字段或运行时字段。
 */
import type { NodeType } from "@canvas/lib/flow/constants";
import type { ApiProviderInfo } from "@canvas/types/api";
import {
  parseLipVoiceExt,
  type LipVoiceEmotionExt,
} from "@canvas/lib/lipVoiceEmotion";

/** 版本化的 localStorage key，便于后续结构演进时整体失效 */
export const LAST_NODE_CONFIG_STORAGE_KEY =
  "china-digital.flow.nodeConfigDefaults.v1";

/** textNode 记忆字段 */
export interface TextNodeConfig {
  provider?: string;
}

/** imageNode 记忆字段 */
export interface ImageNodeConfig {
  provider?: string;
  aspectRatio?: string;
  resolution?: string;
  imageCount?: number;
  quality?: string;
  background?: string;
}

/** videoNode 记忆字段（字段名与节点 data 对齐，便于直接种入） */
export interface VideoNodeConfig {
  provider?: string;
  videoMode?: string;
  videoAspectRatio?: string;
  videoDuration?: number;
  videoResolution?: string;
  hasSound?: boolean;
  outputFormat?: string;
  lipSyncVoiceId?: string;
}

/** audioNode 记忆字段 */
export interface AudioNodeConfig {
  provider?: string;
  voice?: string;
  genre?: string;
  lipVoiceExt?: LipVoiceEmotionExt;
}

/** 节点类型 → 记忆配置形状 */
export interface NodeConfigByType {
  textNode: TextNodeConfig;
  imageNode: ImageNodeConfig;
  videoNode: VideoNodeConfig;
  audioNode: AudioNodeConfig;
}

/** 支持记忆的生成节点类型 */
export type GenerationNodeType = keyof NodeConfigByType;

/** 任意一种记忆配置 */
export type StoredNodeConfig = NodeConfigByType[GenerationNodeType];

const GENERATION_NODE_TYPES: readonly GenerationNodeType[] = [
  "textNode",
  "imageNode",
  "videoNode",
  "audioNode",
];

/** 判断是否为支持记忆的生成节点类型 */
export function isGenerationNodeType(
  nodeType: NodeType,
): nodeType is GenerationNodeType {
  return (GENERATION_NODE_TYPES as readonly string[]).includes(nodeType);
}

// ---- 字段级校验工具（任意 unknown → 合法值或 undefined）----

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function asPositiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asLipVoiceExt(value: unknown): LipVoiceEmotionExt | undefined {
  if (!value || typeof value !== "object") return undefined;
  return parseLipVoiceExt(value);
}

/** 移除对象中值为 undefined 的键；若结果为空则返回 null */
function compact<T extends object>(obj: T): T | null {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    if (val !== undefined) out[key] = val;
  }
  return Object.keys(out).length > 0 ? (out as T) : null;
}

/**
 * 从任意 data 中提取并校验该节点类型的可记忆配置。
 * 仅保留类型合法的生成相关字段，过滤掉内容/运行时字段。
 * 没有任何合法字段时返回 null（视为无缓存）。
 */
export function sanitizeNodeConfigForStorage(
  nodeType: GenerationNodeType,
  data: Record<string, unknown> | undefined | null,
): StoredNodeConfig | null {
  const d = (data ?? {}) as Record<string, unknown>;

  switch (nodeType) {
    case "textNode":
      return compact<TextNodeConfig>({
        provider: asNonEmptyString(d.provider),
      });
    case "imageNode":
      return compact<ImageNodeConfig>({
        provider: asNonEmptyString(d.provider),
        aspectRatio: asNonEmptyString(d.aspectRatio),
        resolution: asNonEmptyString(d.resolution),
        imageCount: asPositiveNumber(d.imageCount),
        quality: asNonEmptyString(d.quality),
        background: asNonEmptyString(d.background),
      });
    case "videoNode":
      return compact<VideoNodeConfig>({
        provider: asNonEmptyString(d.provider),
        videoMode: asNonEmptyString(d.videoMode),
        videoAspectRatio: asNonEmptyString(d.videoAspectRatio),
        videoDuration: asPositiveNumber(d.videoDuration),
        videoResolution: asNonEmptyString(d.videoResolution),
        hasSound: asBoolean(d.hasSound),
        outputFormat: asNonEmptyString(d.outputFormat),
        lipSyncVoiceId: asNonEmptyString(d.lipSyncVoiceId),
      });
    case "audioNode":
      return compact<AudioNodeConfig>({
        provider: asNonEmptyString(d.provider),
        voice: asNonEmptyString(d.voice),
        genre: asNonEmptyString(d.genre),
        lipVoiceExt: asLipVoiceExt(d.lipVoiceExt),
      });
    default:
      return null;
  }
}

/** 安全读取整张缓存表；任何异常都视为空表 */
function readStore(): Partial<Record<GenerationNodeType, unknown>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LAST_NODE_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Partial<Record<GenerationNodeType, unknown>>;
  } catch {
    return {};
  }
}

/**
 * 读取同类型最近一次有效配置（候选默认值）。
 * 读取失败、缓存损坏、字段非法时一律返回 null（按现有默认逻辑创建）。
 */
export function getLastNodeConfig<T extends GenerationNodeType>(
  nodeType: T,
): NodeConfigByType[T] | null {
  const store = readStore();
  const entry = store[nodeType];
  if (!entry || typeof entry !== "object") return null;
  // 读取时再次过 schema 校验，避免历史结构/手改污染
  return sanitizeNodeConfigForStorage(
    nodeType,
    entry as Record<string, unknown>,
  ) as NodeConfigByType[T] | null;
}

/**
 * 保存同类型最近一次有效配置。
 * 入参会先经过 sanitize，只落地合法的生成相关字段；写入失败安全忽略。
 */
export function saveLastNodeConfig(
  nodeType: GenerationNodeType,
  config: Record<string, unknown> | null | undefined,
): void {
  if (typeof window === "undefined") return;
  const sanitized = sanitizeNodeConfigForStorage(nodeType, config ?? null);
  if (!sanitized) return;
  try {
    const store = readStore();
    store[nodeType] = sanitized;
    window.localStorage.setItem(
      LAST_NODE_CONFIG_STORAGE_KEY,
      JSON.stringify(store),
    );
  } catch {
    // 配额/隐私模式等异常一律忽略，不影响生成主流程
  }
}

// ---- 兼容性裁剪：在 providers 加载后，按最终 provider 能力过滤缓存字段 ----
//
// 这些函数只做「字段是否被 provider 支持」的校验，不涉及前置节点依赖。
// videoMode 的前置节点兼容性仍由 VideoNode 既有自动选择逻辑负责，避免两套规则。

/**
 * 校验缓存 provider 是否可用（在列表中且通过自定义 allow 判断，如付费解锁限制）。
 * 通过返回该 provider id；否则返回 undefined，调用方回退到自身默认 provider。
 */
export function pickInheritedProviderId(
  candidateProviderId: string | undefined,
  providers: ApiProviderInfo[],
  isAllowed: (provider: ApiProviderInfo) => boolean = () => true,
): string | undefined {
  if (!candidateProviderId || providers.length === 0) return undefined;
  const matched = providers.find(
    (p) => p.id === candidateProviderId && isAllowed(p),
  );
  return matched ? matched.id : undefined;
}

/** 仅保留被该 provider 支持的 image 设置字段（provider 无关字段直接透传） */
export function resolveInheritedImageConfig(
  candidate: ImageNodeConfig | null | undefined,
  provider: ApiProviderInfo | undefined,
): ImageNodeConfig {
  if (!candidate || !provider) return {};
  const out: ImageNodeConfig = {};
  if (
    candidate.aspectRatio &&
    provider.supportedImageAspectRatios?.some(
      (a) => a.value === candidate.aspectRatio,
    )
  ) {
    out.aspectRatio = candidate.aspectRatio;
  }
  if (
    candidate.resolution &&
    provider.supportedImageResolutions?.some((r) => r === candidate.resolution)
  ) {
    out.resolution = candidate.resolution;
  }
  if (
    candidate.imageCount &&
    provider.supportedImageCounts?.some((c) => c.value === candidate.imageCount)
  ) {
    out.imageCount = candidate.imageCount;
  }
  if (
    candidate.quality &&
    provider.supportedImageQualities?.some((q) => q.value === candidate.quality)
  ) {
    out.quality = candidate.quality;
  }
  if (
    candidate.background &&
    provider.supportedImageBackgrounds?.some(
      (item) => item.value === candidate.background,
    )
  ) {
    out.background = candidate.background;
  }
  return out;
}

/**
 * 仅保留被该 provider 支持的 video 设置字段。
 * videoMode 仅做「provider 是否支持」校验；前置节点数量/类型兼容性交给
 * VideoNode 自身的自动选择逻辑处理。
 */
export function resolveInheritedVideoConfig(
  candidate: VideoNodeConfig | null | undefined,
  provider: ApiProviderInfo | undefined,
): VideoNodeConfig {
  if (!candidate || !provider) return {};
  const out: VideoNodeConfig = {};
  if (
    candidate.videoMode &&
    provider.supportedVideoModes?.some((m) => m.value === candidate.videoMode)
  ) {
    out.videoMode = candidate.videoMode;
  }
  if (
    candidate.videoAspectRatio &&
    provider.supportedVideoAspectRatios?.some(
      (a) => a.value === candidate.videoAspectRatio,
    )
  ) {
    out.videoAspectRatio = candidate.videoAspectRatio;
  }
  if (
    candidate.videoDuration &&
    provider.supportedVideoDurations?.some(
      (d) => d.value === candidate.videoDuration,
    )
  ) {
    out.videoDuration = candidate.videoDuration;
  }
  if (
    candidate.videoResolution &&
    provider.supportedVideoResolutions?.some(
      (r) => r.value === candidate.videoResolution,
    )
  ) {
    out.videoResolution = candidate.videoResolution;
  }
  if (typeof candidate.hasSound === "boolean" && provider.supportsVideoSoundToggle) {
    out.hasSound = candidate.hasSound;
  }
  if (
    candidate.outputFormat &&
    provider.supportedVideoOutputFormats?.some(
      (item) => item.value === candidate.outputFormat,
    )
  ) {
    out.outputFormat = candidate.outputFormat;
  }
  // lipSyncVoiceId 仅对百度对口型 P 有意义，是否使用由组件按 provider 决定
  if (candidate.lipSyncVoiceId) out.lipSyncVoiceId = candidate.lipSyncVoiceId;
  return out;
}

/** 仅保留被该 provider 支持的 audio 设置字段（lipVoiceExt 需 genre 被支持） */
export function resolveInheritedAudioConfig(
  candidate: AudioNodeConfig | null | undefined,
  provider: ApiProviderInfo | undefined,
): AudioNodeConfig {
  if (!candidate || !provider) return {};
  const out: AudioNodeConfig = {};
  if (
    candidate.voice &&
    provider.supportedVoices?.some((v) => v.value === candidate.voice)
  ) {
    out.voice = candidate.voice;
  }
  const genreSupported =
    !!candidate.genre &&
    !!provider.supportedAudioGenres?.some((g) => g.value === candidate.genre);
  if (genreSupported) {
    out.genre = candidate.genre;
    if (candidate.lipVoiceExt) out.lipVoiceExt = candidate.lipVoiceExt;
  }
  return out;
}

/** 新建节点或当前时长非法时的默认秒数：优先 provider.defaultVideoDuration，否则取选项第一项 */
export function resolveDefaultVideoDuration(
  provider:
    | Pick<ApiProviderInfo, "defaultVideoDuration" | "supportedVideoDurations">
    | undefined,
): number | undefined {
  const durations = provider?.supportedVideoDurations;
  if (!durations?.length) return undefined;
  const preferred = provider?.defaultVideoDuration;
  if (
    typeof preferred === "number" &&
    durations.some((item) => item.value === preferred)
  ) {
    return preferred;
  }
  return durations[0].value;
}

/** 新建节点或当前分辨率非法时的默认档：优先 provider.defaultVideoResolution，否则取选项第一项 */
export function resolveDefaultVideoResolution(
  provider:
    | Pick<ApiProviderInfo, "defaultVideoResolution" | "supportedVideoResolutions">
    | undefined,
): string | undefined {
  const resolutions = provider?.supportedVideoResolutions;
  if (!resolutions?.length) return undefined;
  const preferred = provider?.defaultVideoResolution;
  if (
    typeof preferred === "string" &&
    resolutions.some((item) => item.value === preferred)
  ) {
    return preferred;
  }
  return resolutions[0].value;
}

type VideoOutputFormatProvider = Pick<
  ApiProviderInfo,
  "defaultVideoOutputFormat" | "supportedVideoOutputFormats"
>;

/** 新建节点或当前格式非法时的默认封装：优先 provider.defaultVideoOutputFormat，否则取选项第一项（2.5 为 MOV） */
export function resolveDefaultVideoOutputFormat(
  provider: VideoOutputFormatProvider | undefined,
): string | undefined {
  const formats = provider?.supportedVideoOutputFormats;
  if (!formats?.length) return undefined;
  const preferred = provider?.defaultVideoOutputFormat;
  if (preferred && formats.some((item) => item.value === preferred)) {
    return preferred;
  }
  return formats[0].value;
}

/** 当前选择合法则沿用，否则回落 provider 默认；提供商未声明格式时不发送 */
export function resolveSelectedVideoOutputFormat(
  provider: VideoOutputFormatProvider | undefined,
  selected?: string,
): "mp4" | "mov" | undefined {
  const formats = provider?.supportedVideoOutputFormats;
  if (!formats?.length) return undefined;
  const resolved =
    selected && formats.some((item) => item.value === selected)
      ? selected
      : resolveDefaultVideoOutputFormat(provider);
  if (resolved === "mp4" || resolved === "mov") return resolved;
  return undefined;
}
