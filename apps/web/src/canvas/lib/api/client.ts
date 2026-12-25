/**
 * 后端 API 客户端
 * 统一导出所有 API 函数，保持向后兼容
 */

// 导出类型
export type { ApiProviderInfo } from "@canvas/types/api";

// 导出封装的 fetch 函数
export { $fetch, $get, $post, $put, $delete } from "./fetch";

// 导出 OSS 相关 API
export { getOssUploadUrl, uploadToOss, downloadFile } from "./oss";

// 导出生成相关 API
export {
  generateImage,
  generateVideo,
  generateAudio,
  generateText,
  generateReversePrompt,
  optimizeSeedancePrompt,
  createTopazHdTask,
  createMultiAngleTask,
  createSubtitleEraseTask,
  createVideoEnhanceTask,
  createVideoInterpolationTask,
  getProviders,
} from "./generate";
export type {
  SubtitleEraseRequest,
  SubtitleEraseResponse,
  VideoEnhanceRequest,
  VideoEnhanceResponse,
  VideoInterpolationRequest,
  VideoInterpolationResponse,
  SeedancePromptOptimizeRequest,
} from "./generate";

// 导出任务相关 API
export { getTasks, getTask, deleteTaskItem } from "./tasks";

// 导出资产相关 API
export { getAssets, getAsset, deleteAsset, getAssetTags, updateAssetMeta } from "./assets";

// 导出积分相关 API
export { getCredits, getCreditsPricing, getCreditsTransactions } from "./credits";

// 导出团队相关 API
export { getTeams, createTeam } from "./teams";
