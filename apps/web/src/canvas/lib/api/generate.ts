/**
 * 生成相关 API
 */

import { $get, $post } from "./fetch";
import type { ApiProviderInfo } from "@canvas/types/api";
import type { LipVoiceEmotionExt } from "@canvas/lib/lipVoiceEmotion";
import type { ImageResolution } from "@canvas/constants/generation.constants";
import {
  flowRequestFetchOpts,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";
import type { SubtitleEraseDraft } from "@canvas/lib/flow/subtitleErase";
import type { VideoEnhanceSubmitBody } from "@canvas/lib/flow/videoEnhance";
import type { VideoInterpolationSubmitBody } from "@canvas/lib/flow/videoInterpolation";

/**
 * 生成图片（异步任务，立即返回任务ID）
 */
export async function generateImage(params: {
  provider?: string;
  mode?: "text-to-image" | "image-to-image";
  prompt: string;
  aspectRatio?: string;
  /** 标准档位 1K–4K，或悠船 MJ 8.x 的 hd | default */
  resolution?: ImageResolution | "hd" | "default" | string;
  imageCount?: number;
  /** 图片画质档位，仅特定 provider 生效 */
  quality?: "low" | "medium" | "high" | "xhigh" | "max";
  /** 图片背景，仅特定 provider 生效，不影响计费 */
  background?: "auto" | "transparent" | "opaque";
  inputImages?: string[];
  inputAssetIds?: string[];
  projectId?: string;
  nodeId?: string;
  /** 节点先写上这个号再提交，刷新后才能对上任务。 */
  taskId?: string;
  /** 全景等：服务端拼接系统提示词，不在 UI 展示正文 */
  usePanoramaSystemPrompt?: boolean;
  /** 画布「/」图片指令 stable id；模板在服务端与 prompt 拼接 */
  slashPresetId?: string;
  /** 有 slashPresetId 时：当前节点输入框纯文本，用于落库 assets.prompt */
  assetPromptPlain?: string;
}, requestScope?: FlowProjectRequestScope): Promise<{
  taskId: string;
  message: string;
}> {
  return $post("/generate/image", params, flowRequestFetchOpts(requestScope));
}

/**
 * 生成视频（异步任务，立即返回任务ID）
 */
export async function generateVideo(params: {
  prompt: string;
  mode?:
    | "text-to-video"
    | "image-to-video"
    | "multi-image-reference"
    | "video-to-video"
    | "video-edit"
    | "video-extend";
  duration?: number;
  resolution?: string;
  aspectRatio?: string;
  inputImages?: string[];
  inputVideos?: string[];
  /** Seedance 2.0 等支持音频输入的模型可附带音频 URL 列表 */
  inputAudios?: string[];
  inputAssetIds?: string[];
  hasSound?: boolean;
  /** 输出封装；仅 Seedance 2.5 支持，缺省 mov */
  outputFormat?: "mp4" | "mov";
  provider?: string;
  projectId?: string;
  nodeId?: string;
  /** 节点先写上这个号再提交，刷新后才能对上任务。 */
  taskId?: string;
  /** 视频输入模式下输入视频的总时长（秒），用于后端积分精确计算 */
  inputVideoDuration?: number;
  /** 有参考音频时输入音频总时长（秒），用于官方时长上限校验 */
  inputAudioDuration?: number;
  /** 多段参考视频每段时长（秒），与 inputVideos 对应 */
  inputVideoDurations?: number[];
  /** 多段参考音频每段时长（秒），与 inputAudios 对应 */
  inputAudioDurations?: number[];
  /** 百度对口型 P：文本驱动时的音色 voiceId */
  lipSyncVoiceId?: string;
  /** Seedance 2.5 生成 480p 样片；与 draftSourceTaskId 互斥 */
  draft?: boolean;
  /** Seedance 2.5 基于该样片（平台任务 ID）生成 1080p 正片；后端忽略素材与其余生成参数 */
  draftSourceTaskId?: string;
  /** 画布「/」视频指令 stable id；模板在服务端与 prompt 拼接 */
  slashPresetId?: string;
  /** 有 slashPresetId 时：当前节点输入框纯文本，用于落库 assets.prompt */
  assetPromptPlain?: string;
}, requestScope?: FlowProjectRequestScope): Promise<{
  taskId: string;
  message: string;
}> {
  return $post("/generate/video", params, flowRequestFetchOpts(requestScope));
}

/**
 * 生成音频（异步任务，立即返回任务ID）
 */
export async function generateAudio(params: {
  prompt: string;
  audioType?: string;
  audioMode?: string;
  voice?: string;
  genre?: string;
  duration?: number;
  provider?: string;
  referenceAudio?: string; // 参考音频 URL（用于声音复刻模式）
  ext?: LipVoiceEmotionExt;
  inputAssetIds?: string[];
  projectId?: string;
  nodeId?: string;
  /** 节点先写上这个号再提交，刷新后才能对上任务。 */
  taskId?: string;
}, requestScope?: FlowProjectRequestScope): Promise<{
  taskId: string;
  message: string;
}> {
  return $post("/generate/audio", params, flowRequestFetchOpts(requestScope));
}

/**
 * 生成文本（异步任务，立即返回任务ID）
 */
export async function generateText(params: {
  prompt: string;
  provider?: string;
  inputImages?: string[];
  maxTokens?: number;
  temperature?: number;
  /** 是否启用剧本系统提示词（与后端 TextGenerateDto 一致） */
  useScriptSystemPrompt?: boolean;
  projectId?: string;
  nodeId?: string;
  /** 节点先写上这个号再提交，刷新后才能对上任务。 */
  taskId?: string;
}, requestScope?: FlowProjectRequestScope): Promise<{
  taskId: string;
  message: string;
}> {
  return $post("/generate/text", params, flowRequestFetchOpts(requestScope));
}

/**
 * 获取可用的API提供商列表
 */
export async function getProviders(): Promise<ApiProviderInfo[]> {
  return $get<ApiProviderInfo[]>("/generate/providers");
}

/**
 * 提示词反推（异步任务，立即返回任务 ID）
 * POST /generate/reverse-prompt → 202 { taskId, message }
 */
export async function generateReversePrompt(
  body: {
    imageUrl: string;
    provider?: string;
    projectId?: string;
    nodeId?: string;
    taskId?: string;
  },
  requestScope?: FlowProjectRequestScope,
): Promise<{
  taskId: string;
  message: string;
}> {
  return $post("/generate/reverse-prompt", body, flowRequestFetchOpts(requestScope));
}

export interface SeedancePromptOptimizeRequest {
  prompt: string;
  videoMode?: string;
  aspectRatio?: string;
  duration?: number;
  resolution?: string;
  hasSound?: boolean;
  outputFormat?: string;
  mentionLabels?: string[];
  projectId?: string;
  sourceNodeId?: string;
}

/**
 * Seedance 2.5 提示词优化（异步任务，立即返回任务 ID）
 * POST /generate/seedance-prompt-optimize → 202 { taskId, message }
 * 不绑定视频节点 task_id。
 */
export async function optimizeSeedancePrompt(
  body: SeedancePromptOptimizeRequest,
  requestScope?: FlowProjectRequestScope,
): Promise<{
  taskId: string;
  message: string;
}> {
  return $post(
    "/generate/seedance-prompt-optimize",
    body,
    flowRequestFetchOpts(requestScope),
  );
}

/**
 * 创建 Topaz HD 增强任务（图片节点工具栏 HD 图标）
 * 传入当前图片 URL，返回任务 ID，前端将 task_id 写入处理结果节点后由 Realtime 更新状态
 * 接口路径保持兼容：/generate/topaz-hd
 */
export async function createTopazHdTask(
  imageUrl: string,
  projectId?: string,
  inputAssetIds?: string[],
  model?:
    | "Standard V2"
    | "Low Resolution V2"
    | "CGI"
    | "High Fidelity V2"
    | "Text Refine",
  resolution?: "2K" | "4K",
  outputWidth?: number,
  outputHeight?: number,
  nodeId?: string,
  provider?: string,
  taskId?: string,
  requestScope?: FlowProjectRequestScope,
): Promise<{
  taskId: string;
  message: string;
}> {
  return $post(
    "/generate/topaz-hd",
    {
      imageUrl,
      projectId,
      nodeId,
      provider,
      taskId,
      inputAssetIds,
      model,
      resolution,
      outputWidth,
      outputHeight,
    },
    flowRequestFetchOpts(requestScope),
  );
}

export interface MultiAngleRequest {
  imageUrl: string;
  prompt: string;
  projectId?: string;
  nodeId?: string;
  inputAssetIds?: string[];
}

/** 创建画布多角度任务。走 RunningHub 工作流，不经过模型下拉。 */
export async function createMultiAngleTask(
  params: MultiAngleRequest,
  requestScope?: FlowProjectRequestScope,
): Promise<{
  taskId: string;
  message: string;
}> {
  return $post("/generate/multi-angle", params, flowRequestFetchOpts(requestScope));
}

/** 字幕擦除请求：草稿参数 + 输入视频来源与下游节点绑定 */
export interface SubtitleEraseRequest extends Omit<SubtitleEraseDraft, "subtitleFilter"> {
  subtitleFilter?: SubtitleEraseDraft["subtitleFilter"];
  projectId?: string;
  /** 承载结果的下游视频节点 */
  nodeId: string;
  sourceNodeId: string;
  /** 有 assetId 时后端走可信资产路径，否则用受限 OSS URL 后备 */
  sourceAssetId?: string;
  sourceVideoUrl: string;
  sourceDuration: number;
}

export interface SubtitleEraseResponse {
  taskId: string;
  nodeId: string;
  status: "pending";
}

/**
 * 创建字幕擦除任务（视频节点工具栏「字幕擦除」）
 * 独立视频后处理工具，不走常规视频 Provider 路径
 */
export async function createSubtitleEraseTask(
  params: SubtitleEraseRequest,
  requestScope?: FlowProjectRequestScope,
): Promise<SubtitleEraseResponse> {
  return $post(
    "/generate/video-tools/subtitle-erase",
    params,
    flowRequestFetchOpts(requestScope),
  );
}

/** 画质增强请求：增强参数 + 输入视频来源与下游节点绑定 */
export interface VideoEnhanceRequest extends VideoEnhanceSubmitBody {
  projectId?: string;
  /** 承载结果的下游视频节点 */
  nodeId: string;
  sourceNodeId: string;
  /** 有 assetId 时后端走可信资产路径，否则用受限 OSS URL 后备 */
  sourceAssetId?: string;
  sourceVideoUrl?: string;
  sourceDuration?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  sourceFps?: number | null;
}

export interface VideoEnhanceResponse {
  taskId: string;
  nodeId: string;
  status: "pending";
}

/**
 * 创建画质增强任务（视频节点工具栏「画质增强」）
 * 独立视频后处理工具，不走常规视频 Provider 路径
 */
export async function createVideoEnhanceTask(
  params: VideoEnhanceRequest,
  requestScope?: FlowProjectRequestScope,
): Promise<VideoEnhanceResponse> {
  return $post(
    "/generate/video-tools/video-enhance",
    params,
    flowRequestFetchOpts(requestScope),
  );
}

/** 视频插帧请求：插帧参数 + 输入视频来源与下游节点绑定 */
export type VideoInterpolationRequest = VideoInterpolationSubmitBody;

export interface VideoInterpolationResponse {
  taskId: string;
  nodeId: string;
  status: "pending";
}

/**
 * 创建视频插帧任务（视频节点工具栏「视频插帧」）
 * 独立视频后处理工具，不走常规视频 Provider 路径
 */
export async function createVideoInterpolationTask(
  body: VideoInterpolationSubmitBody,
  opts?: FlowProjectRequestScope,
): Promise<VideoInterpolationResponse> {
  return $post(
    "/generate/video-tools/video-interpolation",
    body,
    flowRequestFetchOpts(opts),
  );
}
