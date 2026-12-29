import { MEDIA_PROTOCOLS, type AudioProtocolId, type ImageProtocolId, type VideoProtocolId } from "@/providers/protocols";
import { CHANNELS, CLOUD_CHANNEL_IDS, channelPresets, isCloudChannel } from "./channels";
import { capabilityFromModelMeta, guessCapability, type ModelCapability } from "./model-capability";
import type { ChannelSettingsState } from "./settings-store";

export type { ModelCapability };
export { guessCapability };
export type ModelProtocol = "openai-chat" | AudioProtocolId | ImageProtocolId | VideoProtocolId;
export type ModelSource = "preset" | "fetched" | "manual";

export type CatalogModel = {
  id: string;
  name: string;
  capability: ModelCapability;
  protocol: ModelProtocol;
  /** 用户在设置里改过协议后锁定，默认猜测不再覆盖。 */
  protocolPinned?: boolean;
  /** 用户在设置里改过用途后锁定，拉取和重新打开设置时不再按名字重猜。 */
  capabilityPinned?: boolean;
  enabled: boolean;
  source: ModelSource;
  note?: string;
};

export const MODEL_CAPABILITIES: Array<{ id: ModelCapability; label: string }> = [
  { id: "chat", label: "对话" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "unknown", label: "未分类" },
];

export const MODEL_PROTOCOLS: Array<{
  id: ModelProtocol;
  capability: ModelCapability;
  label: string;
  path: string;
}> = [
  { id: "openai-chat", capability: "chat", label: "OpenAI 对话", path: "POST /v1/chat/completions" },
  ...MEDIA_PROTOCOLS,
];

export function capabilityLabel(capability: ModelCapability) {
  return MODEL_CAPABILITIES.find((item) => item.id === capability)?.label || capability;
}

export function protocolsFor(capability: ModelCapability) {
  return MODEL_PROTOCOLS.filter((item) => item.capability === capability);
}

export function protocolLabel(protocol: ModelProtocol) {
  return MODEL_PROTOCOLS.find((item) => item.id === protocol)?.label || protocol;
}

/** 官方渠道各有固定协议；中转和自定义渠道按模型名猜，用户可以在设置里改。 */
const CHANNEL_PROTOCOLS: Partial<Record<string, { image: ImageProtocolId; video: VideoProtocolId }>> = {
  ark: { image: "ark-image", video: "ark-video" },
  dashscope: { image: "dashscope-image", video: "dashscope-video" },
  kling: { image: "kling-image", video: "kling-video" },
  gemini: { image: "gemini-image", video: "gemini-video" },
  fal: { image: "fal-image", video: "fal-video" },
  replicate: { image: "replicate-image", video: "replicate-video" },
};

/** 语音渠道各有自己的接口，没有登记时按 OpenAI 兼容语音处理。 */
const AUDIO_PROTOCOLS: Partial<Record<string, ModelProtocol>> = {
  manju: "media-audio",
  fal: "fal-audio",
  replicate: "replicate-audio",
};

/** 名称里带这些标记时，先按厂商官方接口猜；猜错了由用户在设置里改。 */
const OFFICIAL_PASSTHROUGH = /(?:^|[-_./\s])(official|guanfang)(?:$|[-_./\s])|官转|官方/i;

export function looksLikeOfficialPassthrough(id: string) {
  return OFFICIAL_PASSTHROUGH.test(id);
}

function officialPassthroughProtocol(
  channelId: string,
  capability: ModelCapability,
  id: string,
): ModelProtocol | null {
  if (CHANNEL_PROTOCOLS[channelId] || !looksLikeOfficialPassthrough(id)) return null;
  if (capability === "video" && /seedance|doubao|^ep-/i.test(id)) return "ark-video";
  if (capability === "image" && /seedream/i.test(id)) return "ark-image";
  return null;
}

function guessedProtocol(channelId: string, capability: ModelCapability, id: string, saved?: ModelProtocol) {
  if (saved && protocolsFor(capability).some((item) => item.id === saved)) return saved;
  return defaultProtocol(channelId, capability, id);
}

export function defaultProtocol(channelId: string, capability: ModelCapability, id: string): ModelProtocol {
  // 未分类模型不预设协议，真正提交时按节点用途在 resolveModelTarget 里现算。
  if (capability === "unknown" || capability === "chat") return "openai-chat";
  if (capability === "audio") return AUDIO_PROTOCOLS[channelId] || "openai-speech";
  const official = CHANNEL_PROTOCOLS[channelId];
  if (official) return official[capability];
  const passthrough = officialPassthroughProtocol(channelId, capability, id);
  if (passthrough) return passthrough;
  if (capability === "image") return channelId === "manju" ? "media-image" : "openai-images";
  if (channelId === "manju" && /seedance|doubao|^ep-/i.test(id)) return "ark-video";
  return channelId === "manju" ? "media-video" : "openai-video";
}

function presetModels(channelId: string): CatalogModel[] {
  return channelPresets(channelId).map((item) => ({
    id: item.id,
    name: item.name,
    capability: item.capability,
    protocol: defaultProtocol(channelId, item.capability, item.id),
    enabled: true,
    source: "preset",
    note: item.note,
  }));
}

function isCapability(value: unknown): value is ModelCapability {
  return (
    value === "chat" || value === "image" || value === "video" || value === "audio" || value === "unknown"
  );
}

function normalizeModel(raw: unknown, channelId: string, fallback: ModelCapability): CatalogModel | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Partial<CatalogModel>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!id) return null;
  const source: ModelSource = rec.source === "manual" ? "manual" : rec.source === "preset" ? "preset" : "fetched";
  const capabilityPinned = rec.capabilityPinned === true;
  const savedCapability = isCapability(rec.capability) ? rec.capability : fallback;
  // 拉取来的模型如果用户没改过用途，按当前规则重猜，避免旧的错误分类一直留着。
  const capability =
    capabilityPinned || source !== "fetched" ? savedCapability : guessCapability(id);
  const savedProtocol = protocolsFor(capability).some((item) => item.id === rec.protocol)
    ? (rec.protocol as ModelProtocol)
    : undefined;
  const protocolPinned = rec.protocolPinned === true;
  const protocol = protocolPinned && savedProtocol
    ? savedProtocol
    : guessedProtocol(channelId, capability, id, savedProtocol);
  const name = typeof rec.name === "string" ? rec.name.trim() : "";
  return {
    id,
    name: name || id,
    capability,
    protocol,
    protocolPinned: protocolPinned || undefined,
    capabilityPinned: capabilityPinned || undefined,
    enabled: Boolean(rec.enabled),
    source,
    note: typeof rec.note === "string" && rec.note.trim() ? rec.note.trim() : undefined,
  };
}

/**
 * 读取渠道保存的模型清单。没有保存过时直接用内置预设；
 * 新版本加入的预设会补进来，用户对预设的启用和用途修改保持不变。
 * 老的自定义渠道只有对话模型，缺少用途时按对话处理。
 */
export function normalizeCatalog(
  raw: unknown,
  channelId: string,
  fallback: ModelCapability = "chat",
): CatalogModel[] {
  const presets = presetModels(channelId);
  if (!Array.isArray(raw)) return presets;
  const saved = new Map<string, CatalogModel>();
  for (const item of raw) {
    const model = normalizeModel(item, channelId, fallback);
    if (model && !saved.has(model.id)) saved.set(model.id, model);
  }
  const presetIds = new Set(presets.map((item) => item.id));
  const merged = presets.map((preset) => {
    const own = saved.get(preset.id);
    return own ? { ...own, source: "preset" as const, note: preset.note } : preset;
  });
  for (const model of saved.values()) {
    if (presetIds.has(model.id)) continue;
    merged.push(model.source === "preset" ? { ...model, source: "fetched" } : model);
  }
  return merged;
}

export function mergeFetchedModels(
  existing: CatalogModel[],
  fetched: Array<{ id: string; type?: string }>,
  channelId: string,
) {
  const fetchedIds = new Set(fetched.map((item) => item.id));
  const kept = existing
    .filter((model) => model.source !== "fetched" || model.enabled || fetchedIds.has(model.id))
    .map((model) => {
      if (model.source === "fetched" && !model.capabilityPinned) {
        const capability = guessCapability(model.id);
        return {
          ...model,
          capability,
          protocol: model.protocolPinned
            ? model.protocol
            : guessedProtocol(channelId, capability, model.id, model.protocol),
        };
      }
      return model.protocolPinned
        ? model
        : { ...model, protocol: guessedProtocol(channelId, model.capability, model.id, model.protocol) };
    });
  const seen = new Set(kept.map((model) => model.id));
  let added = 0;
  for (const item of fetched) {
    if (seen.has(item.id)) continue;
    const capability = capabilityFromModelMeta(item.type) ?? guessCapability(item.id);
    kept.push({
      id: item.id,
      name: item.id,
      capability,
      protocol: defaultProtocol(channelId, capability, item.id),
      // 图片、视频、音频拉下来就能在对应节点里选；对话模型仍默认关闭，避免列表一下子铺满。
      enabled: capability !== "chat",
      source: "fetched",
    });
    added += 1;
  }
  return { models: kept, added };
}

export function upsertManualModel(existing: CatalogModel[], id: string, name: string, channelId: string) {
  const modelId = id.trim();
  if (!modelId) return existing;
  const index = existing.findIndex((model) => model.id === modelId);
  if (index >= 0) {
    return existing.map((model, itemIndex) =>
      itemIndex === index
        ? { ...model, name: name.trim() || model.name, enabled: true }
        : model,
    );
  }
  const capability = guessCapability(modelId);
  return [
    ...existing,
    {
      id: modelId,
      name: name.trim() || modelId,
      capability,
      protocol: defaultProtocol(channelId, capability, modelId),
      enabled: true,
      source: "manual" as const,
    },
  ];
}

export function setModelCapability(model: CatalogModel, capability: ModelCapability, channelId: string): CatalogModel {
  return {
    ...model,
    capability,
    capabilityPinned: true,
    protocol: defaultProtocol(channelId, capability, model.id),
    protocolPinned: undefined,
  };
}

export function setModelProtocol(model: CatalogModel, protocol: ModelProtocol): CatalogModel {
  return { ...model, protocol, protocolPinned: true };
}

export type CatalogChannel = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  ready: boolean;
  models: CatalogModel[];
};

export function catalogChannels(settings: ChannelSettingsState): CatalogChannel[] {
  return [
    ...CLOUD_CHANNEL_IDS.map((id) => ({
      id,
      name: CHANNELS.find((channel) => channel.id === id)?.name || id,
      baseUrl: settings[id].baseUrl,
      apiKey: settings[id].apiKey,
      ready: Boolean(settings[id].apiKey.trim()),
      models: settings[id].models,
    })),
    ...settings.custom.map((channel) => ({
      id: channel.id,
      name: channel.name || "自定义渠道",
      baseUrl: channel.baseUrl,
      apiKey: channel.apiKey,
      ready: Boolean(channel.apiKey.trim() && channel.baseUrl.trim()),
      models: channel.models,
    })),
  ];
}

export type ModelOption = {
  value: string;
  channelId: string;
  channelName: string;
  model: CatalogModel;
};

export function selectionValue(channelId: string, modelId: string) {
  return `${channelId}::${modelId}`;
}

export function parseSelection(value: string) {
  const index = value.indexOf("::");
  if (index < 0) return null;
  return { channelId: value.slice(0, index), modelId: value.slice(index + 2) };
}

/**
 * 节点只按用途筛选：已配置渠道里启用的、用途相符的模型。
 * 未分类（unknown）的模型也带出来排在后面，避免名字猜不中时被彻底藏起来，让用户能手动确认用途。
 */
export function modelOptions(settings: ChannelSettingsState, capability: ModelCapability): ModelOption[] {
  return catalogChannels(settings).flatMap((channel) =>
    channel.ready
      ? channel.models
          .filter((model) => model.enabled && (model.capability === capability || model.capability === "unknown"))
          .sort((a, b) => Number(a.capability === "unknown") - Number(b.capability === "unknown"))
          .map((model) => ({
            value: selectionValue(channel.id, model.id),
            channelId: channel.id,
            channelName: channel.name,
            model,
          }))
      : [],
  );
}

export function findCatalogModel(settings: ChannelSettingsState, channelId: string, modelId: string) {
  const channel = catalogChannels(settings).find((item) => item.id === channelId);
  return { channel, model: channel?.models.find((item) => item.id === modelId) };
}

export type ModelTarget = {
  channelId: string;
  channelName: string;
  protocol: ModelProtocol;
  baseUrl: string;
  apiKey: string;
};

export function resolveModelTarget(
  settings: ChannelSettingsState,
  capability: ModelCapability,
  channelId: string,
  modelId: string,
): { ok: true; target: ModelTarget } | { ok: false; error: string } {
  const { channel, model } = findCatalogModel(settings, channelId, modelId);
  if (!channel) return { ok: false, error: "模型原来使用的渠道已不存在，请重新选择模型。" };
  if (!channel.apiKey.trim()) {
    return { ok: false, error: `还没有配置${channel.name} API Key，请先到设置里填写。` };
  }
  if (!channel.baseUrl.trim()) {
    return { ok: false, error: `${channel.name} 还没有填写服务地址，请先到设置里填写。` };
  }
  if (!model) return { ok: false, error: "这个模型已不在渠道目录里，请重新选择模型。" };
  if (!model.enabled) return { ok: false, error: `模型 ${model.name} 已关闭，请先到设置里启用，或重新选择模型。` };
  if (model.capability !== capability && model.capability !== "unknown") {
    return { ok: false, error: `模型 ${model.name} 的用途不是当前生成类型，请重新选择模型。` };
  }
  return {
    ok: true,
    target: {
      channelId: channel.id,
      channelName: channel.name,
      // 未分类模型还没有确定协议，按当前节点用途现算一个默认协议。
      protocol: model.capability === "unknown" ? defaultProtocol(channel.id, capability, model.id) : model.protocol,
      baseUrl: channel.baseUrl,
      apiKey: channel.apiKey,
    },
  };
}

/** 写回某个渠道里某个模型的设置（云端内置渠道或自定义渠道都支持）。 */
export function updateCatalogModel(
  settings: ChannelSettingsState,
  channelId: string,
  modelId: string,
  patch: (model: CatalogModel) => CatalogModel,
): ChannelSettingsState {
  const mapModels = (models: CatalogModel[]) => models.map((model) => (model.id === modelId ? patch(model) : model));
  if (isCloudChannel(channelId)) {
    return { ...settings, [channelId]: { ...settings[channelId], models: mapModels(settings[channelId].models) } };
  }
  return {
    ...settings,
    custom: settings.custom.map((channel) =>
      channel.id === channelId ? { ...channel, models: mapModels(channel.models) } : channel,
    ),
  };
}

export function catalogModelName(settings: ChannelSettingsState, channelId: string, modelId: string) {
  return findCatalogModel(settings, channelId, modelId).model?.name || modelId;
}

export function channelDisplayName(settings: ChannelSettingsState, channelId: string) {
  return catalogChannels(settings).find((item) => item.id === channelId)?.name || channelId;
}
