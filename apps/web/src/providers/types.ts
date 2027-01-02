import type { ImageQuality, ImageRatio, ImageResolution } from "@/lib/image-models";

export type ProviderAuth = { baseUrl: string; apiKey: string };

export type TaskStatus = "queued" | "processing" | "completed" | "failed";

export type ImageRequest = {
  channelId?: string;
  model: string;
  prompt: string;
  resolution: ImageResolution;
  ratio: ImageRatio;
  quality: ImageQuality;
  /** http(s) 地址或 data URL。 */
  references: string[];
  /** ComfyUI 这类本机协议需要的工作流 JSON，占位符在提交时替换。 */
  workflow?: string;
};

/** 一次只出一张：同步接口直接给图，异步接口给任务 ID。 */
export type ImageJob = { images: string[]; taskId?: string };

export type ImageTaskResult = { status: TaskStatus; images?: string[]; error?: string };

export type VideoGenerateMode = import("@/lib/video-models").VideoGenerateMode;

export type VideoRequest = {
  model: string;
  prompt: string;
  resolution: string;
  ratio: string;
  duration?: number;
  billing?: string;
  omitDuration?: boolean;
  images: string[];
  /** 参考视频（reference_video / input_video 角色），供多模态参考使用。 */
  videos?: string[];
  /** 参考音频（reference_audio 角色），用于音频驱动 / 配乐参考。 */
  audios?: string[];
  /** 文生 / 首尾帧 / 参考图 / 参考生。未传时由协议按素材数量推断。 */
  mode?: VideoGenerateMode;
  /** 方舟 Seedance 2.x 的 generate_audio。未传时保持开启。 */
  hasSound?: boolean;
  /** ComfyUI 这类本机协议需要的工作流 JSON，占位符在提交时替换。 */
  workflow?: string;
};

export type VideoTaskResult = { status: TaskStatus; videos?: string[]; progress?: string; error?: string };

/** 名称和接口路径登记在 protocols.ts，这里只有实现。 */
export type ImageProvider<Id extends string = string> = {
  id: Id;
  capability: "image";
  generate(auth: ProviderAuth, request: ImageRequest): Promise<ImageJob>;
  /** 只有会返回任务 ID 的协议需要实现。 */
  query?(auth: ProviderAuth, taskId: string): Promise<ImageTaskResult>;
};

export type VideoProvider<Id extends string = string> = {
  id: Id;
  capability: "video";
  create(auth: ProviderAuth, request: VideoRequest): Promise<{ taskId: string }>;
  query(auth: ProviderAuth, taskId: string): Promise<VideoTaskResult>;
};

/** 语音：提交拿任务 ID，再轮询结果（媒体接口、fal、Replicate 都是这个形态）。 */
export type AudioProvider<Id extends string = string> = {
  id: Id;
  capability: "audio";
  create(auth: ProviderAuth, request: { model: string; prompt: string; voice?: string }): Promise<{ taskId: string }>;
  query(auth: ProviderAuth, taskId: string): Promise<{ status: TaskStatus; audio?: string; error?: string }>;
};

/** 上游错误。message 直接展示给用户，status 作为接口响应码。 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}
