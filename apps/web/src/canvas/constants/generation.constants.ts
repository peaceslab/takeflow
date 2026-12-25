/**
 * 生成相关常量定义（与后端保持一致）
 */

/**
 * 应用品牌信息
 */
export const APP_NAME = "TakeFlow";
export const APP_DESCRIPTION = "本地 AI 工作站";

/**
 * 图片分辨率选项（单一数据源，新增分辨率只需改此处）
 * 需与后端 china-digital-server/src/common/constants/generation.constants.ts 保持一致
 */
export const IMAGE_RESOLUTIONS = ["1K", "1.5K", "2K", "3K", "4K", "8K"] as const;

/** 图片分辨率类型（由 IMAGE_RESOLUTIONS 推导） */
export type ImageResolution = (typeof IMAGE_RESOLUTIONS)[number];

/**
 * 视频分辨率选项
 */
export const VIDEO_RESOLUTIONS = [
  { value: "480p", label: "480p SD" },
  { value: "720p", label: "720p HD" },
  { value: "1080p", label: "1080p Full HD" },
] as const;

/**
 * 图片宽高比选项
 */
export const IMAGE_ASPECT_RATIOS = [
  { value: "16:9", label: "16:9 横屏" },
  { value: "9:16", label: "9:16 竖屏" },
  { value: "4:3", label: "4:3 标准" },
  { value: "3:4", label: "3:4 竖屏标准" },
  { value: "3:2", label: "3:2 横屏" },
  { value: "2:3", label: "2:3 竖屏" },
  { value: "21:9", label: "21:9 超宽屏" },
  { value: "1:1", label: "1:1 正方形" },
] as const;

/**
 * 视频宽高比选项
 */
export const VIDEO_ASPECT_RATIOS = [
  { value: "16:9", label: "16:9 横屏" },
  { value: "9:16", label: "9:16 竖屏" },
  { value: "4:3", label: "4:3 标准" },
  { value: "3:4", label: "3:4 竖屏标准" },
  { value: "21:9", label: "21:9 超宽屏" },
  { value: "1:1", label: "1:1 正方形" },
] as const;

/**
 * 视频时长选项（单位：秒）
 */
export const VIDEO_DURATIONS = [
  { value: 5, label: "5 秒" },
  { value: 10, label: "10 秒" },
] as const;

/**
 * 图片生成数量限制
 */
export const IMAGE_COUNT_MIN = 1;
export const IMAGE_COUNT_MAX = 4;

/**
 * 视频时长限制（单位：秒）
 */
export const VIDEO_DURATION_MIN = 3;
export const VIDEO_DURATION_MAX = 60;

/**
 * 音频时长限制（单位：秒）
 */
export const AUDIO_DURATION_MIN = 10;
export const AUDIO_DURATION_MAX = 300;

/** TTS（indextts2.4）prompt 字数上限 */
export const INDEXTTS24_MAX_PROMPT_CHARS = 5000;

/**
 * 输入图片数量限制
 */
export const INPUT_IMAGES_MAX = 10;

/**
 * 文件上传相关常量
 */
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/jpg",
];
export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];
