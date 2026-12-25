/**
 * 协议的展示信息，浏览器端（设置页下拉、模型清单）也会读取。
 * 这里只能放纯数据：实现放在各自的 provider 文件里，并在 registry.ts 登记。
 */
export const MEDIA_PROTOCOLS = [
  { id: "openai-images", capability: "image", label: "OpenAI 生图", path: "POST /v1/images/generations" },
  { id: "media-image", capability: "image", label: "媒体接口生图", path: "POST /v1/media/generate" },
  { id: "ark-image", capability: "image", label: "火山方舟生图", path: "POST /api/v3/images/generations" },
  {
    id: "dashscope-image",
    capability: "image",
    label: "百炼万相生图",
    path: "POST /api/v1/services/aigc/image-generation/generation",
  },
  { id: "kling-image", capability: "image", label: "可灵生图", path: "POST /v1/images/generations" },
  {
    id: "gemini-image",
    capability: "image",
    label: "Gemini 原生生图",
    path: "POST /v1beta/models/{model}:generateContent",
  },
  { id: "openai-video", capability: "video", label: "OpenAI 视频", path: "POST /v1/videos" },
  { id: "media-video", capability: "video", label: "媒体接口视频", path: "POST /v1/media/generate" },
  { id: "ark-video", capability: "video", label: "火山方舟视频", path: "POST /api/v3/contents/generations/tasks" },
  {
    id: "dashscope-video",
    capability: "video",
    label: "百炼万相视频",
    path: "POST /api/v1/services/aigc/video-generation/video-synthesis",
  },
  { id: "kling-video", capability: "video", label: "可灵视频", path: "POST /v1/videos/{text2video|image2video}" },
  { id: "gemini-video", capability: "video", label: "Gemini Omni 视频", path: "POST /v1beta/interactions" },
  { id: "openai-speech", capability: "audio", label: "OpenAI 语音", path: "POST /v1/audio/speech" },
  { id: "media-audio", capability: "audio", label: "媒体接口语音", path: "POST /v1/media/generate" },
] as const;

type MediaProtocol = (typeof MEDIA_PROTOCOLS)[number];

export type ImageProtocolId = Extract<MediaProtocol, { capability: "image" }>["id"];
export type VideoProtocolId = Extract<MediaProtocol, { capability: "video" }>["id"];
export type AudioProtocolId = Extract<MediaProtocol, { capability: "audio" }>["id"];
