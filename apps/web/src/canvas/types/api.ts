import type { ImageResolution } from "@canvas/constants/generation.constants";
import type { LipVoiceEmotionExt } from "@canvas/lib/lipVoiceEmotion";
import type { VideoGenerateMode } from "@/lib/video-models";

/**
 * API 提供商类型
 * 使用 string 类型以支持动态扩展，后端添加新提供商时前端无需修改类型定义
 * 后端通过 /generate/providers API 返回所有可用的提供商列表
 *
 * 已知的提供商 ID（仅供参考，实际以 API 返回为准）：
 * - jimeng: 即梦 4.0
 * - jimeng-4.5: 即梦 4.5
 * - nanobanana: Nano Banana
 * - nanobanana-pro: Nano Banana Pro
 * - midjourney: Midjourney
 * - midjourney-v8.1: MJ V8.1（悠船）
 * - midjourney-v8.2: MJ V8.2（悠船）
 * - kling: 可灵
 * - kling-1.6: 可灵 1.6
 * - sora2: Sora2
 * - sora2-pro: Sora2 Pro
 * - deepseek-3.2-pro: DeepSeek 3.2 Pro
 */
export type ApiProvider = string;

/**
 * 生成类型
 */
export type GenerateType = "text" | "image" | "video" | "audio";

/**
 * 分辨率选项（从 constants 导入，支持 API 返回的扩展值）
 */
export type Resolution = ImageResolution | string;

/**
 * 图片生成模式配置
 */
export interface ImageModeConfig {
  value: ImageGenerateMode;
  label: string;
  description?: string;
  /** Reference image bounds; missing → catalog treats as 0 (fail-closed). */
  minImages?: number;
  maxImages?: number;
}

/**
 * API 提供商信息
 */
export interface ApiProviderInfo {
  id: ApiProvider;
  name: string;
  description?: string;
  supportedTypes: GenerateType[];
  icon?: string;
  // 支持的分辨率选项（图片生成）
  supportedImageResolutions?: Resolution[];
  // 支持的宽高比选项（图片生成）
  supportedImageAspectRatios?: Array<{
    value: string;
    label: string;
  }>;
  // 分辨率限定的图片宽高比；未声明的分辨率使用 supportedImageAspectRatios 全量选项
  supportedImageResolutionAspectRatios?: Record<string, string[]>;
  // 支持的图片生成模式
  supportedImageModes?: ImageModeConfig[];
  // 支持的图片生成张数
  supportedImageCounts?: Array<{
    value: number;
    label: string;
  }>;
  // 支持的图片画质档位（仅声明的 provider 渲染画质下拉）
  supportedImageQualities?: Array<{
    value: string;
    label: string;
  }>;
  defaultImageQuality?: string;
  supportedImageBackgrounds?: Array<{
    value: string;
    label: string;
  }>;
  defaultImageBackground?: string;
  /** 悠船 Midjourney 8.x：是否展示「原生 2K」开关（resolution: hd | default） */
  supportsYouchuanNative2kToggle?: boolean;
  // 支持的宽高比选项（视频生成）
  supportedVideoAspectRatios?: Array<{
    value: string;
    label: string;
  }>;
  // 支持的时长选项（视频生成，单位：秒）
  supportedVideoDurations?: Array<{
    value: number;
    label: string;
  }>;
  /** 视频时长默认值（秒）。新建节点或当前值非法时优先使用 */
  defaultVideoDuration?: number;
  // 支持的分辨率选项（视频生成）
  supportedVideoResolutions?: Array<{
    value: string;
    label: string;
  }>;
  /** 视频分辨率默认值。新建节点或当前值非法时优先使用 */
  defaultVideoResolution?: string;
  // 支持的视频生成模式
  supportedVideoModes?: VideoModeConfig[];
  // 视频是否支持有声/无声切换
  supportsVideoSoundToggle?: boolean;
  // 视频默认是否有声
  defaultHasSound?: boolean;
  /** 输出封装选项；未声明则前端不渲染格式选择（目前仅 Seedance 2.5） */
  supportedVideoOutputFormats?: Array<{
    value: string;
    label: string;
  }>;
  /** 输出封装默认值；新建节点或当前值非法时使用 */
  defaultVideoOutputFormat?: string;
  /** 是否支持样片模式（目前仅 Seedance 2.5 满血版 / 补贴版） */
  supportsDraftMode?: boolean;
  /** 允许开样片的视频模式；未声明时按 text/image/multi-image/video-to-video 四种 */
  draftSupportedModes?: VideoGenerateMode[];
  // 支持的音频生成模式
  supportedAudioModes?: Array<{
    value: string;
    label: string;
    description?: string;
  }>;
  // 音频语气/参考模式（如 LipVoice genre）
  supportedAudioGenres?: Array<{
    value: string;
    label: string;
    description?: string;
  }>;
  // 支持的音色选项
  supportedVoices?: Array<{
    value: string;
    label: string;
  }>;
  // 计费配置
  pricingConfig?: {
    defaultModel: string;
    models?: Record<string, string>;
    /** 画质 → model 映射；命中时优先于 models[generationMode] */
    qualityModels?: Record<string, string>;
  };
  // 提供商族名（如 wan, jimeng），用于计费规则匹配
  providerFamily?: string;
}

/**
 * 图片生成模式
 */
export type ImageGenerateMode = "text-to-image" | "image-to-image";

/**
 * 图片生成参数
 */
export interface ImageGenerateParams {
  prompt: string; // 必填：提示词
  mode?: ImageGenerateMode; // 生成模式：文生图或图生图
  aspectRatio?: string; // 画幅比例：16:9、9:16、1:1 等
  resolution?: Resolution; // 分辨率：1K、2K、4K 等
  imageCount?: number; // 生成张数：1-4张
  /** 图片画质档位，仅特定 provider 生效 */
  quality?: "low" | "medium" | "high" | "xhigh" | "max";
  /** 图片背景，仅特定 provider 生效，不影响计费 */
  background?: "auto" | "transparent" | "opaque";
  // 图生图相关参数
  inputImages?: string[]; // Base64 编码的图片数组（支持单图或多图）
  /** 画布「/」图片指令 */
  slashPresetId?: string;
  assetPromptPlain?: string;
  [key: string]: unknown; // 允许额外的参数
}

/**
 * 视频生成模式；以 @/lib/video-models（进而 @takeflow/react）的能力表为唯一来源。
 */
export type { VideoGenerateMode };

/**
 * 视频模式配置
 */
export interface VideoModeConfig {
  value: VideoGenerateMode;
  label: string;
  description?: string;
  // 模式特定配置
  minImages?: number; // 最少图片数
  maxImages?: number; // 最多图片数
  minVideos?: number; // 最少参考视频数（视频输入模式）
  maxVideos?: number; // 最多参考视频数（视频输入模式）
  maxAudios?: number; // 最多参考音频数
  supportsFirstLastFrame?: boolean; // 是否支持首尾帧（在 image-to-video 模式下）
  supportsVideoReference?: boolean; // 是否支持参考视频输入
  supportsAudioReference?: boolean; // 是否支持参考音频输入
  /** 该模式可消费的输入槽位 id（由能力表下发，UI 显隐与提示从这里派生） */
  slots?: string[];
  /** 同一模式内不能同时使用的槽位对 */
  mutex?: Array<[string, string]>;
}

/**
 * 视频生成参数
 */
export interface VideoGenerateParams {
  prompt: string;
  mode?: VideoGenerateMode;
  duration?: number;
  resolution?: string;
  aspectRatio?: string; // 宽高比：16:9、9:16、1:1 等
  inputImages?: string[]; // 参考图片URL数组
  inputVideos?: string[]; // 参考视频URL数组（视频输入模式）
  inputAudios?: string[]; // 参考音频URL数组（音频驱动 / 配乐参考）
  /** 百度对口型 P：无 inputAudios 时 TTS 音色 voiceId（与后端 BAIDU_LIPSYNC_P_VOICE_IDS 一致） */
  lipSyncVoiceId?: string;
  hasSound?: boolean;
  /** 输出封装；仅 Seedance 2.5 支持，缺省 mov */
  outputFormat?: "mp4" | "mov";
  /** 画布「/」视频指令 stable id；模板在服务端与 prompt 拼接 */
  slashPresetId?: string;
  /** 有 slashPresetId 时：当前节点输入框纯文本，用于落库 assets.prompt */
  assetPromptPlain?: string;
  [key: string]: unknown;
}

/**
 * 音频生成参数
 */
export interface AudioGenerateParams {
  prompt: string;
  audioType?: string;
  audioMode?: string;
  voice?: string;
  genre?: string;
  duration?: number;
  referenceAudio?: string; // 参考音频 URL（用于声音复刻模式）
  /** LipVoice 语气参考（genre=1）情绪强度 */
  ext?: LipVoiceEmotionExt;
  [key: string]: unknown;
}

/**
 * 生成结果
 */
export interface GenerateResult {
  url: string; // 第一张图片URL（兼容性）
  taskId?: string; // 异步任务ID
  metadata?: {
    resolution?: Resolution; // 分辨率
    aspectRatio?: string; // 画幅比例
    urls?: string[]; // 所有图片URL数组
    count?: number; // 图片数量
    sizes?: Array<{ width: number; height: number }>; // 图片尺寸数组
    generatedImages?: number; // 实际生成的图片数量
    usage?: unknown; // API使用信息
    duration?: number; // 视频/音频时长
    fileSize?: number; // 文件大小
    [key: string]: unknown;
  };
}

/**
 * 生成错误
 */
export interface GenerateError {
  code: string;
  message: string;
  details?: unknown;
}

/**
 * API 提供商接口规范
 */
export interface IApiProvider {
  /**
   * 提供商ID
   */
  readonly id: ApiProvider;

  /**
   * 提供商名称
   */
  readonly name: string;

  /**
   * 支持的类型
   */
  readonly supportedTypes: GenerateType[];

  /**
   * 生成图片
   */
  generateImage?(params: ImageGenerateParams): Promise<GenerateResult>;

  /**
   * 生成视频
   */
  generateVideo?(params: VideoGenerateParams): Promise<GenerateResult>;

  /**
   * 生成音频
   */
  generateAudio?(params: AudioGenerateParams): Promise<GenerateResult>;

  /**
   * 检查任务状态（用于异步任务）
   */
  checkTaskStatus?(taskId: string): Promise<{
    status: "pending" | "processing" | "completed" | "failed";
    result?: GenerateResult;
    error?: GenerateError;
  }>;
}
