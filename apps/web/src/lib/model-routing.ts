import type { CatalogModel, ModelProtocol } from "./model-catalog";
import type { ModelCapability } from "./model-capability";
import {
  MEDIA_PROTOCOLS,
  type ImageProtocolId,
  type VideoProtocolId,
} from "@/providers/protocols";

/** 官方渠道各有固定协议；中转和自定义渠道按模型名猜，用户可以在设置里改。 */
const CHANNEL_PROTOCOLS: Partial<
  Record<string, { image: ImageProtocolId; video: VideoProtocolId }>
> = {
  ark: { image: "ark-image", video: "ark-video" },
  dashscope: { image: "dashscope-image", video: "dashscope-video" },
  kling: { image: "kling-image", video: "kling-video" },
  gemini: { image: "gemini-image", video: "gemini-video" },
  fal: { image: "fal-image", video: "fal-video" },
  replicate: { image: "replicate-image", video: "replicate-video" },
};

/** 语音渠道各有自己的接口，没有登记时按 OpenAI 兼容语音处理。 */
const AUDIO_PROTOCOLS: Partial<Record<string, ModelProtocol>> = {
  gemini: "gemini-speech",
  fal: "fal-audio",
  replicate: "replicate-audio",
};

/** 名称里带这些标记时，先按厂商官方接口猜；猜错了由用户在设置里改。 */
const OFFICIAL_PASSTHROUGH =
  /(?:^|[-_./\s])(official|guanfang)(?:$|[-_./\s])|官转|官方/i;

export function looksLikeOfficialPassthrough(id: string) {
  return OFFICIAL_PASSTHROUGH.test(id);
}

function officialPassthroughProtocol(
  channelId: string,
  capability: ModelCapability,
  id: string,
): ModelProtocol | null {
  if (CHANNEL_PROTOCOLS[channelId] || !looksLikeOfficialPassthrough(id))
    return null;
  if (capability === "video" && /seedance|doubao|^ep-/i.test(id))
    return "ark-video";
  if (capability === "image" && /seedream/i.test(id)) return "ark-image";
  return null;
}

// Remote metadata may select a known wire format, never a host or an arbitrary URL.
const paths = new Map<string, ModelProtocol[]>([
  ["/v1/images/generations", ["openai-images"]],
  ["/v1/chat/completions", ["openai-chat", "chat-image"]],
  ["/v1/media/generate", ["media-image", "media-video", "media-audio"]],
  ["/v1/audio/speech", ["openai-speech"]],
  ["/v1/videos", ["openai-video"]],
  ["/api/v3/images/generations", ["ark-image"]],
  ["/api/v3/contents/generations/tasks", ["ark-video"]],
  ["/mj/submit/imagine", ["mj-proxy"]],
]);

export function declaredProtocols(row: Record<string, unknown>) {
  const hints = new Set<ModelProtocol>();
  for (const key of [
    "endpoint",
    "endpoints",
    "supported_endpoints",
    "supported_endpoint_types",
    "api_path",
  ]) {
    const value = row[key];
    if (value == null) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (entry?.method && String(entry.method).toUpperCase() !== "POST")
        continue;
      const path = typeof entry === "string" ? entry : entry?.path;
      if (typeof path !== "string") continue;
      const normalized = path
        .trim()
        .replace(/^POST\s+/i, "")
        .replace(/\/+$/, "");
      for (const protocol of paths.get(normalized) ?? []) hints.add(protocol);
    }
  }
  return hints.size ? [...hints] : undefined;
}

export function cleanProtocolHints(raw: unknown): ModelProtocol[] | undefined {
  if (!Array.isArray(raw)) return;
  const allowed = new Set([...paths.values()].flat());
  const hints = [
    ...new Set(raw.filter((id): id is ModelProtocol => allowed.has(id))),
  ];
  return hints.length ? hints : undefined;
}

type Route = Pick<CatalogModel, "id" | "capability"> &
  Partial<Pick<CatalogModel, "protocol" | "protocolPinned" | "protocolHints">>;

function matches(protocol: ModelProtocol, capability: ModelCapability) {
  if (protocol === "openai-chat") return capability === "chat";
  return MEDIA_PROTOCOLS.some(
    (item) => item.id === protocol && item.capability === capability,
  );
}

export function modelRoute(
  channel: string,
  model: Route,
): { protocol: ModelProtocol; source: string } {
  const { id, capability, protocol } = model;
  if (model.protocolPinned && protocol && matches(protocol, capability))
    return { protocol, source: "手动锁定" };
  if (capability === "unknown")
    return { protocol: "openai-chat", source: "待确认用途" };
  if (capability === "chat")
    return { protocol: "openai-chat", source: "兼容对话" };
  // Verified exceptions win over ambiguous or outdated reseller listings.
  if (channel === "token75" && capability === "audio" && id === "seed-tts-3")
    return { protocol: "token75-audio", source: "实测规则" };
  if (channel === "token75" && capability === "image" && id === "gpt-image-2")
    return { protocol: "chat-image", source: "实测规则" };
  const native = Object.hasOwn(CHANNEL_PROTOCOLS, channel)
    ? CHANNEL_PROTOCOLS[channel]
    : undefined;
  if (capability !== "audio" && native)
    return { protocol: native[capability], source: "官方协议" };
  if (channel === "openrouter") {
    const router = {
      image: "openrouter-image",
      video: "openrouter-video",
      audio: "openrouter-speech",
    } as const;
    return { protocol: router[capability], source: "官方协议" };
  }
  if (channel === "token75" && capability === "video")
    return { protocol: "token75-video", source: "渠道规则" };
  if (
    channel === "dashscope" &&
    capability === "audio" &&
    /^qwen(?:3)?-tts(?:-flash)?(?:-\d{4}-\d{2}-\d{2})?$/i.test(id)
  ) {
    return { protocol: "dashscope-speech", source: "官方协议" };
  }
  if (
    capability === "audio" &&
    Object.hasOwn(AUDIO_PROTOCOLS, channel) &&
    AUDIO_PROTOCOLS[channel]
  ) {
    return { protocol: AUDIO_PROTOCOLS[channel], source: "官方协议" };
  }
  const hints =
    model.protocolHints?.filter((item) => matches(item, capability)) ?? [];
  if (hints.length === 1 && !native && channel !== "openai")
    return { protocol: hints[0], source: "渠道声明" };
  const compatible = {
    audio: "openai-speech",
    image: "openai-images",
    video: "openai-video",
  } as const;
  if (channel === "openai")
    return { protocol: compatible[capability], source: "官方协议" };
  if (hints.length > 1) {
    const preferred = defaultProtocol(channel, capability, id);
    return {
      protocol: hints.includes(preferred) ? preferred : hints[0],
      source: "多个接口，待确认",
    };
  }
  const inferred = officialPassthroughProtocol(channel, capability, id);
  if (inferred) return { protocol: inferred, source: "名称推断" };
  if (channel === "manju") {
    if (capability === "video" && /seedance|doubao|^ep-/i.test(id))
      return { protocol: "ark-video", source: "名称推断" };
    const media = {
      audio: "media-audio",
      image: "media-image",
      video: "media-video",
    } as const;
    return { protocol: media[capability], source: "渠道规则" };
  }
  if (
    channel !== "openai" &&
    capability === "image" &&
    /gemini|nano[-_\s]?banana/i.test(id)
  ) {
    return { protocol: "gemini-relay-image", source: "名称推断" };
  }
  return { protocol: compatible[capability], source: "兼容推断" };
}

export function defaultProtocol(
  channel: string,
  capability: ModelCapability,
  id: string,
) {
  return modelRoute(channel, { id, capability }).protocol;
}

export function automaticProtocol(
  model: CatalogModel,
  channel: string,
): CatalogModel {
  const next = { ...model, protocolPinned: undefined };
  return { ...next, protocol: modelRoute(channel, next).protocol };
}
