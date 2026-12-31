import { ARK_DEFAULT_BASE_URL } from "./ark";
import { COMFYUI_DEFAULT_BASE_URL } from "./comfyui";

export type ChannelKind = "cloud" | "local";
export type ChannelStatus = "ready" | "soon";

export type PresetModel = {
  id: string;
  name: string;
  capability: "chat" | "image" | "video" | "audio";
  note?: string;
};

export type Channel = {
  id: string;
  name: string;
  kind: ChannelKind;
  status: ChannelStatus;
  summary: string;
  defaultBaseUrl?: string;
  /** 申请密钥、开通模型的控制台。 */
  console?: { label: string; href: string };
  /** 是否提供 OpenAI 兼容的 GET /models，用于「拉取模型列表」。 */
  listModels?: boolean;
  /** 不走 OpenAI 兼容 /models 时，用这个本地代理路由拉取模型列表。 */
  listModelsPath?: string;
  presets: PresetModel[];
};

/** 填地址和 Key 的内置云端渠道，顺序即设置页和模型选择里的顺序。 */
export const CLOUD_CHANNEL_IDS = [
  "token75",
  "manju",
  "ark",
  "dashscope",
  "kling",
  "gemini",
  "openrouter",
  "fal",
  "replicate",
] as const;
export type CloudChannelId = (typeof CLOUD_CHANNEL_IDS)[number];

export function isCloudChannel(id: string): id is CloudChannelId {
  return (CLOUD_CHANNEL_IDS as readonly string[]).includes(id);
}

export const CHANNELS: Channel[] = [
  {
    id: "token75",
    name: "Token75",
    kind: "cloud",
    status: "ready",
    summary: "NewAPI 中转：对话、生图、视频和语音",
    defaultBaseUrl: "https://www.token75.com",
    console: { label: "Token75 控制台", href: "https://www.token75.com/" },
    listModels: true,
    presets: [],
  },
  {
    id: "manju",
    name: "漫剧猫",
    kind: "cloud",
    status: "ready",
    summary: "对话、媒体接口生图、视频与语音、火山方舟视频",
    defaultBaseUrl: "https://api.lingkeai.ai",
    listModels: true,
    presets: [
      { id: "tt-5.6-luna", name: "TT-5.6 Luna", capability: "chat", note: "更快更省，适合日常大量对话" },
      { id: "tt-5.6-sol", name: "TT-5.6 Sol", capability: "chat", note: "旗舰，复杂专业任务" },
      { id: "tt-5.6-terra", name: "TT-5.6 Terra", capability: "chat", note: "智能与成本更平衡" },
      { id: "tt-6-astra", name: "TT-6 Astra", capability: "chat", note: "旗舰推理与编码" },
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", capability: "chat", note: "深度推理" },
      { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash", capability: "chat", note: "更快更省" },
      { id: "qwen3.8-flash", name: "千问 3.8 Flash", capability: "chat", note: "响应快，支持图片输入" },
      { id: "qwen3.8-max", name: "千问 3.8 Max", capability: "chat", note: "旗舰，适合复杂推理和写作" },
      { id: "banana-pro", name: "纳米香蕉 Pro", capability: "image", note: "1K / 2K / 4K · 文生、参考图" },
      { id: "banana-2", name: "纳米香蕉 2", capability: "image", note: "1K / 2K / 4K · 文生、参考图" },
      { id: "tt-image-2.5", name: "GPT Image 2.5", capability: "image", note: "1K / 2K / 4K · 文生、参考图" },
      { id: "tt-image-2.5-token", name: "GPT Image 2.5 官转", capability: "image", note: "官转 · 1K / 2K / 4K" },
      { id: "tt-image-2", name: "GPT Image 2", capability: "image", note: "1K / 2K / 4K · 文生、参考图" },
      { id: "tt-image-2-token", name: "GPT Image 2 官转", capability: "image", note: "官转 · 1K / 2K / 4K" },
      { id: "minimax-h3", name: "MiniMax H3", capability: "video", note: "文生仅 768P / 1080P，带参考图可用 2K / 4K" },
      { id: "seedance-2.0-guanfang", name: "Seedance 2.0", capability: "video", note: "480p / 720p / 1080p，4–15 秒" },
      { id: "seedance-2.5-guanfang", name: "Seedance 2.5", capability: "video", note: "480p / 720p / 1080p，4–30 秒" },
    ],
  },
  {
    id: "ark",
    name: "火山方舟",
    kind: "cloud",
    status: "ready",
    summary: "字节官方：豆包对话、Seedream 生图、Seedance 视频",
    defaultBaseUrl: ARK_DEFAULT_BASE_URL,
    console: { label: "火山方舟控制台", href: "https://console.volcengine.com/ark" },
    listModels: true,
    presets: [
      { id: "doubao-seed-2-1-pro-260915", name: "豆包 Seed 2.1 Pro", capability: "chat", note: "旗舰，深度思考，支持图片输入" },
      { id: "doubao-seed-2-1-lite-260915", name: "豆包 Seed 2.1 Lite", capability: "chat", note: "更快更省" },
      { id: "doubao-seed-2-0-mini-260428", name: "豆包 Seed 2.0 Mini", capability: "chat", note: "轻量低延迟" },
      { id: "doubao-seedream-5-5-261028", name: "Seedream 5.5", capability: "image", note: "1K / 1.5K / 2K · 文生、最多 10 张参考图" },
      { id: "doubao-seedream-5-0-pro-260628", name: "Seedream 5.0 Pro", capability: "image", note: "1K / 2K · 文生、多图参考" },
      { id: "doubao-seedream-4-0-260415", name: "Seedream 4.0", capability: "image", note: "1K / 2K / 4K · 最多 14 张参考图" },
      { id: "doubao-seedance-2-5-260628", name: "Seedance 2.5", capability: "video", note: "480p–4K，4–30 秒，最多 30 张参考图" },
      { id: "doubao-seedance-2-5-flash-261115", name: "Seedance 2.5 Flash", capability: "video", note: "480p / 720p，4–30 秒，更快更省" },
      { id: "doubao-seedance-2-0-260128", name: "Seedance 2.0", capability: "video", note: "480p–4K，4–15 秒" },
      { id: "doubao-seedance-2-0-fast-260128", name: "Seedance 2.0 Fast", capability: "video", note: "480p / 720p，4–15 秒" },
    ],
  },
  {
    id: "dashscope",
    name: "阿里云百炼",
    kind: "cloud",
    status: "ready",
    summary: "阿里官方：通义万相生图与视频",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
    console: { label: "百炼控制台", href: "https://bailian.console.aliyun.com/" },
    presets: [
      { id: "wan2.6-t2i", name: "万相 2.6 文生图", capability: "image", note: "约 1.6MP · 文生" },
      { id: "wan2.5-t2i-preview", name: "万相 2.5 文生图", capability: "image", note: "文生" },
      { id: "wan2.2-t2i-flash", name: "万相 2.2 Flash", capability: "image", note: "文生，更快更省" },
      { id: "wan2.6-t2v", name: "万相 2.6 文生视频", capability: "video", note: "720P / 1080P，2–15 秒，只用文字" },
      { id: "wan2.6-i2v", name: "万相 2.6 图生视频", capability: "video", note: "720P / 1080P，2–15 秒，需要首帧图" },
      { id: "wan2.6-r2v", name: "万相 2.6 参考生视频", capability:"video", note:"720P / 1080P，2–10 秒，图和视频合计最多 5 个" },
      { id: "wan2.6-i2v-flash", name: "万相 2.6 图生视频 Flash", capability: "video", note: "需要首帧图，更快更省" },
    ],
  },
  {
    id: "kling",
    name: "可灵",
    kind: "cloud",
    status: "ready",
    summary: "快手官方：可灵视频与可图生图",
    defaultBaseUrl: "https://api-beijing.klingai.com",
    console: { label: "可灵开放平台", href: "https://app.klingai.com/cn/dev/console/application" },
    presets: [
      { id: "kling-v3-image", name: "可灵图片 3.0", capability: "image", note: "1K / 2K · 文生、参考图" },
      { id: "kling-v2-1", name: "可图 2.1", capability: "image", note: "1K / 2K · 文生、参考图" },
      { id: "kling-v3", name: "可灵 3.0", capability: "video", note: "720p / 1080p / 4K，3–15 秒，首尾帧" },
      { id: "kling-v2-6", name: "可灵 2.6", capability: "video", note: "720p / 1080p，5 / 10 秒，首尾帧" },
      { id: "kling-v2-5-turbo", name: "可灵 2.5 Turbo", capability: "video", note: "720p / 1080p，5 / 10 秒" },
    ],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    kind: "cloud",
    status: "ready",
    summary: "谷歌官方：Nano Banana 生图、Gemini Omni 视频",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    console: { label: "Google AI Studio", href: "https://aistudio.google.com/apikey" },
    presets: [
      { id: "gemini-3-pro-image", name: "Nano Banana Pro", capability: "image", note: "1K / 2K / 4K · 文生、多图参考" },
      { id: "gemini-3.1-flash-image", name: "Nano Banana 2", capability: "image", note: "1K / 2K / 4K · 更快更省" },
      { id: "gemini-nano-banana-3", name: "Nano Banana 3", capability: "image", note: "1K / 2K / 4K · 文生、多图参考" },
      { id: "gemini-omni-1.2-flash", name: "Gemini Omni Flash", capability: "video", note: "720p / 1080p / 4K，3–15 秒，16:9 / 9:16" },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "cloud",
    status: "ready",
    summary: "海外聚合：对话、多模态理解和视频生成",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    console: { label: "OpenRouter 控制台", href: "https://openrouter.ai/keys" },
    listModels: true,
    presets: [],
  },
  {
    id: "fal",
    name: "fal.ai",
    kind: "cloud",
    status: "ready",
    summary: "海外生成式平台：生图、视频、语音",
    defaultBaseUrl: "https://queue.fal.run",
    console: { label: "fal.ai 控制台", href: "https://fal.ai/dashboard/keys" },
    listModelsPath: "/api/fal/models",
    presets: [],
  },
  {
    id: "replicate",
    name: "Replicate",
    kind: "cloud",
    status: "ready",
    summary: "海外模型市场：开源生图、视频、语音",
    defaultBaseUrl: "https://api.replicate.com/v1",
    console: { label: "Replicate 控制台", href: "https://replicate.com/account/api-tokens" },
    listModelsPath: "/api/replicate/models",
    presets: [],
  },
  {
    id: "ollama",
    name: "Ollama",
    kind: "local",
    status: "ready",
    summary: "本机大模型，设置地址后测试并拉取 /api/tags",
    defaultBaseUrl: "http://127.0.0.1:11434",
    presets: [],
  },
  {
    id: "comfyui",
    name: "ComfyUI",
    kind: "local",
    status: "ready",
    summary: "本机出图：填地址后把导出的 API 工作流贴进来即可用",
    defaultBaseUrl: COMFYUI_DEFAULT_BASE_URL,
    presets: [],
  },
];

export function channelPresets(channelId: string) {
  return CHANNELS.find((item) => item.id === channelId)?.presets || [];
}

export { OLLAMA_DEFAULT_BASE_URL } from "./ollama";
