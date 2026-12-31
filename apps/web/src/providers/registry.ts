import { arkImage, arkVideo } from "./ark";
import { comfyuiImage, comfyuiVideo } from "./comfyui";
import { dashscopeImage, dashscopeVideo, testDashscope } from "./dashscope";
import { falImage, falVideo, testFal } from "./fal";
import { geminiImage, geminiVideo, testGemini } from "./gemini";
import { klingImage, klingVideo, testKling } from "./kling";
import { mediaImage, mediaVideo } from "./media";
import { mjProxy } from "./imagine";
import { openaiImages } from "./openai-images";
import { routerVideo } from "./openrouter-video";
import { token75Video } from "./token75-video";
import { openaiVideo } from "./openai-video";
import { replicateImage, replicateVideo, testReplicate } from "./replicate";
import type { ImageProtocolId, VideoProtocolId } from "./protocols";
import type { ImageProvider, ProviderAuth, VideoProvider } from "./types";

/** protocols.ts 里登记的每个协议都必须在这里有实现，缺一个会编译失败。 */
const imageProviders: { [Id in ImageProtocolId]: ImageProvider<Id> } = {
  [mjProxy.id]: mjProxy,
  [openaiImages.id]: openaiImages,
  [mediaImage.id]: mediaImage,
  [arkImage.id]: arkImage,
  [dashscopeImage.id]: dashscopeImage,
  [klingImage.id]: klingImage,
  [geminiImage.id]: geminiImage,
  [comfyuiImage.id]: comfyuiImage,
  [falImage.id]: falImage,
  [replicateImage.id]: replicateImage,
};

const videoProviders: { [Id in VideoProtocolId]: VideoProvider<Id> } = {
  [routerVideo.id]: routerVideo,
  [token75Video.id]: token75Video,
  [openaiVideo.id]: openaiVideo,
  [mediaVideo.id]: mediaVideo,
  [arkVideo.id]: arkVideo,
  [dashscopeVideo.id]: dashscopeVideo,
  [klingVideo.id]: klingVideo,
  [geminiVideo.id]: geminiVideo,
  [comfyuiVideo.id]: comfyuiVideo,
  [falVideo.id]: falVideo,
  [replicateVideo.id]: replicateVideo,
};

/** 没有 OpenAI 兼容 /models 的内置渠道，测试连接时用各自的轻量接口验证鉴权。 */
export const channelTests: Record<string, (auth: ProviderAuth) => Promise<void>> = {
  dashscope: testDashscope,
  kling: testKling,
  gemini: testGemini,
  fal: testFal,
  replicate: testReplicate,
};

export function findImageProvider(id: unknown) {
  return typeof id === "string" && Object.hasOwn(imageProviders, id) ? imageProviders[id as ImageProtocolId] : null;
}

export function findVideoProvider(id: unknown) {
  return typeof id === "string" && Object.hasOwn(videoProviders, id) ? videoProviders[id as VideoProtocolId] : null;
}
