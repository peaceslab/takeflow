import { ARK_DEFAULT_BASE_URL } from "./ark";
import { COMFYUI_DEFAULT_BASE_URL } from "./comfyui";

export type ChannelKind = "cloud" | "local";
export type ChannelStatus = "ready" | "soon";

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
};

const BUILTIN_CHANNELS = [
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "cloud",
    status: "ready",
    summary: "海外聚合：对话、多模态理解和视频生成",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    console: { label: "OpenRouter 控制台", href: "https://openrouter.ai/keys" },
    listModels: true,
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
  },
  {
    id: "dashscope",
    name: "阿里云百炼",
    kind: "cloud",
    status: "ready",
    summary: "阿里官方：通义万相生图与视频",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
    console: { label: "百炼控制台", href: "https://bailian.console.aliyun.com/" },
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "cloud",
    status: "ready",
    summary: "OpenAI 官方接口，支持对话、图片、视频和语音",
    defaultBaseUrl: "https://api.openai.com/v1",
    console: { label: "OpenAI 控制台", href: "https://platform.openai.com/api-keys" },
    listModels: true,
  },
  {
    id: "gemini",
    name: "Google Gemini",
    kind: "cloud",
    status: "ready",
    summary: "谷歌官方：Nano Banana 生图、Gemini Omni 视频",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    console: { label: "Google AI Studio", href: "https://aistudio.google.com/apikey" },
  },
  {
    id: "kling",
    name: "可灵",
    kind: "cloud",
    status: "ready",
    summary: "快手官方：可灵视频与可图生图",
    defaultBaseUrl: "https://api-beijing.klingai.com",
    console: { label: "可灵开放平台", href: "https://app.klingai.com/cn/dev/console/application" },
  },
  {
    id: "token75",
    name: "Token75",
    kind: "cloud",
    status: "ready",
    summary: "NewAPI 中转：对话、生图、视频和语音",
    defaultBaseUrl: "https://www.token75.com",
    console: { label: "Token75 控制台", href: "https://www.token75.com/" },
    listModels: true,
  },
  {
    id: "manju",
    name: "漫剧猫",
    kind: "cloud",
    status: "ready",
    summary: "对话、媒体接口生图、视频与语音、火山方舟视频",
    defaultBaseUrl: "https://api.lingkeai.ai",
    listModels: true,
  },
  {
    id: "ollama",
    name: "Ollama",
    kind: "local",
    status: "ready",
    summary: "本机大模型，设置地址后测试并拉取 /api/tags",
    defaultBaseUrl: "http://127.0.0.1:11434",
  },
  {
    id: "comfyui",
    name: "ComfyUI",
    kind: "local",
    status: "ready",
    summary: "本机出图：填地址后把导出的 API 工作流贴进来即可用",
    defaultBaseUrl: COMFYUI_DEFAULT_BASE_URL,
  },
] as const satisfies readonly Channel[];

// 设置页与模型选择器共用同一份顺序。
export const CHANNELS: Channel[] = [...BUILTIN_CHANNELS];
export const CLOUD_CHANNEL_IDS = BUILTIN_CHANNELS.filter(channel => channel.kind === "cloud").map(channel => channel.id);
export type CloudChannelId = (typeof CLOUD_CHANNEL_IDS)[number];

export function isCloudChannel(id: string): id is CloudChannelId {
  return (CLOUD_CHANNEL_IDS as readonly string[]).includes(id);
}

export { OLLAMA_DEFAULT_BASE_URL } from "./ollama";
