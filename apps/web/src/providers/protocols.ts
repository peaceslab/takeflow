/**
 * 协议的展示信息，浏览器端（设置页下拉、模型清单）也会读取。
 * 这里只能放纯数据：实现放在各自的 provider 文件里，并在 registry.ts 登记。
 */
export const MEDIA_PROTOCOLS = [
  { id: "gemini-relay-image", capability: "image", label: "Gemini 中转生图（Bearer）", path: "POST /v1beta/models/{model}:generateContent" },
  { id: "openrouter-image", capability: "image", label: "OpenRouter 生图", path: "POST /api/v1/images" },
  { id: "openai-images", capability: "image", label: "OpenAI 生图", path: "POST /v1/images/generations" },
  { id: "chat-image", capability: "image", label: "对话接口生图", path: "POST /v1/chat/completions" },
  { id: "mj-proxy", capability: "image", label: "Midjourney Proxy", path: "POST /mj/submit/imagine" },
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
  { id: "comfyui-image", capability: "image", label: "ComfyUI 本机工作流", path: "POST /prompt" },
  { id: "openrouter-video", capability: "video", label: "OpenRouter 视频", path: "POST /api/v1/videos" },
  { id: "token75-video", capability: "video", label: "Token75 多模态视频", path: "POST /v1/videos" },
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
  { id: "comfyui-video", capability: "video", label: "ComfyUI 本机工作流", path: "POST /prompt" },
  { id: "fal-image", capability: "image", label: "fal.ai 生图", path: "POST queue.fal.run/{model}" },
  { id: "fal-video", capability: "video", label: "fal.ai 视频", path: "POST queue.fal.run/{model}" },
  { id: "fal-audio", capability: "audio", label: "fal.ai 语音", path: "POST queue.fal.run/{model}" },
  {
    id: "replicate-image",
    capability: "image",
    label: "Replicate 生图",
    path: "POST api.replicate.com/v1/models/{model}/predictions",
  },
  {
    id: "replicate-video",
    capability: "video",
    label: "Replicate 视频",
    path: "POST api.replicate.com/v1/models/{model}/predictions",
  },
  {
    id: "replicate-audio",
    capability: "audio",
    label: "Replicate 语音",
    path: "POST api.replicate.com/v1/models/{model}/predictions",
  },
  { id: "token75-audio", capability: "audio", label: "Token75 Seed TTS", path: "POST /v1/audio/generations" },
  { id: "dashscope-speech", capability: "audio", label: "百炼 Qwen TTS", path: "POST /api/v1/services/aigc/multimodal-generation/generation" },
  { id: "gemini-speech", capability: "audio", label: "Gemini 语音（Interactions）", path: "POST /v1beta/interactions" },
  { id: "openrouter-speech", capability: "audio", label: "OpenRouter 语音", path: "POST /api/v1/audio/speech" },
  { id: "openai-speech", capability: "audio", label: "OpenAI 语音", path: "POST /v1/audio/speech" },
  { id: "media-audio", capability: "audio", label: "媒体接口语音", path: "POST /v1/media/generate" },
] as const;

type MediaProtocol = (typeof MEDIA_PROTOCOLS)[number];

export type ImageProtocolId = Extract<MediaProtocol, { capability: "image" }>["id"];
export type VideoProtocolId = Extract<MediaProtocol, { capability: "video" }>["id"];
export type AudioProtocolId = Extract<MediaProtocol, { capability: "audio" }>["id"];
