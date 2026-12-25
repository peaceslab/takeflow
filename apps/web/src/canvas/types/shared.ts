/**
 * 共享类型定义（与后端保持一致）
 * 这些类型应该与后端 common/types 中的定义保持一致
 */

/**
 * 生成任务类型
 */
export type GenerationType = "image" | "video" | "audio" | "text" | "topaz-hd";

/**
 * 生成任务状态
 */
export type GenerationTaskStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

/**
 * 图片生成模式
 */
export type ImageGenerateMode = "text-to-image" | "image-to-image";

/**
 * 视频生成模式
 */
export type VideoGenerateMode =
  | "text-to-video"
  | "image-to-video"
  | "multi-image-reference"
  | "video-to-video"
  | "video-edit"
  | "video-extend";

/**
 * 分辨率类型（图片）- 从 constants 导入以保持单一数据源
 */
export type { ImageResolution } from "@canvas/constants/generation.constants";

/**
 * 分辨率类型（视频）
 */
export type VideoResolution = "480p" | "720p" | "1080p" | string;

/**
 * 生成任务元数据
 */
export interface GenerationTaskMetadata {
  provider?: string;
  mode?: string;
  aspectRatio?: string;
  resolution?: string;
  imageCount?: number;
  duration?: number;
  audioType?: string;
  providerTaskId?: string;
  providerId?: string;
  [key: string]: unknown;
}

/**
 * 生成任务项（单个生成结果）
 */
export interface GenerationItem {
  id: string;
  url: string;
  thumbnail?: string;
  metadata?: {
    width?: number;
    height?: number;
    duration?: number;
    fileSize?: number;
    [key: string]: unknown;
  };
}

/**
 * 生成任务
 */
export interface GenerationTask {
  id: string;
  type: GenerationType;
  prompt: string;
  status: GenerationTaskStatus;
  createdAt: string;
  items: GenerationItem[];
  error?: string;
  metadata?: GenerationTaskMetadata;
}

/**
 * API 统一响应格式
 * 与后端保持一致：message 在成功时为空字符串，在错误时包含错误信息
 */
export interface ApiResponse<T = unknown> {
  code: number;
  data: T;
  message: string; // 成功时为空字符串，错误时为错误信息（与后端保持一致）
}
