import { historyOf, type VideoRevision } from "./video-policy";
import { cleanLimits, resolveVideoSpec, type VideoLimits } from "./video-limits";
import { MEDIA_PROTOCOLS, type AudioProtocolId, type ImageProtocolId, type VideoProtocolId } from "@/providers/protocols";
import { CHANNELS, CLOUD_CHANNEL_IDS, channelPresets, isCloudChannel } from "./channels";
import { COMFYUI_API_KEY } from "./comfyui";
import { capabilityFromModelMeta, guessCapability, type ModelCapability } from "./model-capability";
import type { ChannelSettingsState, CloudChannelId, CloudChannelSettings } from "./settings-store";

export type { ModelCapability };
export { guessCapability };
export type ModelProtocol = "openai-chat" | AudioProtocolId | ImageProtocolId | VideoProtocolId;
export type ModelSource = "preset" | "fetched" | "manual";

export type CatalogModel = {
  fetchedCapability?: ModelCapability;
  videoHistory?: VideoRevision[];
  videoUpdatedAt?: number;
  videoLimits?: VideoLimits;
  videoCatalog?: VideoLimits;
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
  if (capability==="video" && (channelId==="token75"||channelId==="openrouter"))return defaultProtocol(channelId,capability,id);
  if (saved && protocolsFor(capability).some((item) => item.id === saved)) return saved;
  return defaultProtocol(channelId, capability, id);
}

export function defaultProtocol(channelId: string, capability: ModelCapability, id: string): ModelProtocol {
  // 未分类模型不预设协议，真正提交时按节点用途在 resolveModelTarget 里现算。
  if (capability === "unknown" || capability === "chat") return "openai-chat";
  if (capability === "audio") return AUDIO_PROTOCOLS[channelId] || "openai-speech";
  if (channelId==="token75" && capability==="video") return "token75-video";
  if (channelId==="openrouter" && capability==="video") return "openrouter-video";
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
  const fetchedCapability = isCapability(rec.fetchedCapability)?rec.fetchedCapability:undefined;
  const savedCapability = isCapability(rec.capability) ? rec.capability : fallback;
  // 拉取来的模型如果用户没改过用途，按当前规则重猜，避免旧的错误分类一直留着。
  const capability =
    capabilityPinned || source !== "fetched" ? savedCapability : fetchedCapability ?? guessCapability(id);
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
    fetchedCapability,
    videoHistory:historyOf(rec.videoHistory),
    videoUpdatedAt:Number.isFinite(rec.videoUpdatedAt)?rec.videoUpdatedAt:undefined,
    videoLimits: cleanLimits(rec.videoLimits),
    videoCatalog: cleanLimits(rec.videoCatalog),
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
  fetched: import("./custom-channels").FetchedChannelModel[],
  channelId: string,
) {
  const byId = new Map(fetched.map(item=>[item.id,item]));
  const fetchedIds = new Set(fetched.map((item) => item.id));
  const kept = existing
    .filter((model) => model.source !== "fetched" || model.enabled || fetchedIds.has(model.id))
    .map((model) => {
      if (model.source === "fetched" && !model.capabilityPinned) {
        const capability = capabilityFromModelMeta(byId.get(model.id)?.type) ?? model.fetchedCapability ?? guessCapability(model.id);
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
      // 拉下来的模型一律默认关闭，由用户按需开启，避免列表一下子铺满。
      enabled: false,
      source: "fetched",
    });
    added += 1;
  }
  return { models: kept.map(model=>{
    const info=byId.get(model.id);
    if (!info) return model;
    return {...model,
      fetchedCapability:capabilityFromModelMeta(info.type) ?? model.fetchedCapability,
      name:model.source==="fetched" && info.name ? info.name : model.name,
      videoCatalog:info.videoCatalog ?? model.videoCatalog};
  }), added };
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
  /** 是否填好了连接信息。 */
  ready: boolean;
  /** 渠道级开关。关闭后它的模型不参与模型选择。 */
  enabled: boolean;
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
      enabled: settings[id].enabled !== false,
      models: settings[id].models,
    })),
    ...settings.custom.map((channel) => ({
      id: channel.id,
      name: channel.name || "自定义渠道",
      baseUrl: channel.baseUrl,
      apiKey: channel.apiKey,
      ready: Boolean(channel.apiKey.trim() && channel.baseUrl.trim()),
      enabled: channel.enabled !== false,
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
 * 节点只按用途筛选：已配置且已启用的渠道里、已启用的、用途相符的模型。
 * 未分类（unknown）的模型也带出来排在后面，避免名字猜不中时被彻底藏起来，让用户能手动确认用途。
 */
export function modelOptions(settings: ChannelSettingsState, capability: ModelCapability): ModelOption[] {
  const fromChannels = catalogChannels(settings).flatMap((channel) =>
    channel.ready && channel.enabled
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
  return [...fromChannels, ...comfyuiOptions(settings, capability)];
}

/** ComfyUI 的每条工作流在设置里管理，这里把它们当成图片 / 视频模型带进模型选择。 */
function comfyuiOptions(settings: ChannelSettingsState, capability: ModelCapability): ModelOption[] {
  if (capability !== "image" && capability !== "video") return [];
  if (!settings.comfyui.baseUrl.trim()) return [];
  return settings.comfyui.workflows
    .filter((workflow) => workflow.capability === capability && workflow.name.trim() && workflow.json.trim())
    .map((workflow): ModelOption => ({
      value: selectionValue("comfyui", workflow.id),
      channelId: "comfyui",
      channelName: "ComfyUI",
      model: {
        id: workflow.id,
        name: workflow.name,
        capability: workflow.capability,
        protocol: workflow.capability === "video" ? "comfyui-video" : "comfyui-image",
        enabled: true,
        source: "manual",
        note: workflow.note,
      },
    }));
}

export function findCatalogModel(settings: ChannelSettingsState, channelId: string, modelId: string) {
  const channel = catalogChannels(settings).find((item) => item.id === channelId);
  return { channel, model: channel?.models.find((item) => item.id === modelId) };
}

export type ModelTarget = {
  videoModelId?: string;
  videoLimits?: VideoLimits;
  channelId: string;
  channelName: string;
  protocol: ModelProtocol;
  baseUrl: string;
  apiKey: string;
  /** ComfyUI 这类本机协议要带的工作流 JSON。 */
  workflow?: string;
};

export function resolveModelTarget(
  settings: ChannelSettingsState,
  capability: ModelCapability,
  channelId: string,
  modelId: string,
): { ok: true; target: ModelTarget } | { ok: false; error: string } {
  if (channelId === "comfyui") return resolveComfyuiTarget(settings, capability, modelId);
  const { channel, model } = findCatalogModel(settings, channelId, modelId);
  if (!channel) return { ok: false, error: "模型原来使用的渠道已不存在，请重新选择模型。" };
  if (!channel.apiKey.trim()) {
    return { ok: false, error: `还没有配置${channel.name} API Key，请先到设置里填写。` };
  }
  if (!channel.baseUrl.trim()) {
    return { ok: false, error: `${channel.name} 还没有填写服务地址，请先到设置里填写。` };
  }
  if (!channel.enabled) {
    return { ok: false, error: `渠道${channel.name} 已关闭，请先到设置里重新启用。` };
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
      ...(capability === "video" ? {
        videoLimits: resolveVideoSpec({
          id: model.id, title: model.name, protocol: model.protocol, channel: channel.id,
          catalog: model.videoCatalog, overrides: model.videoLimits,
        }).limits,
        videoModelId: model.id,
      } : {}),
      // 未分类模型还没有确定协议，按当前节点用途现算一个默认协议。
      protocol: model.capability === "unknown" ? defaultProtocol(channel.id, capability, model.id) : model.protocol,
      baseUrl: channel.baseUrl,
      apiKey: channel.apiKey,
    },
  };
}

/** ComfyUI 的「模型」就是设置里的一条工作流，出图时要把工作流 JSON 一起带上。 */
function resolveComfyuiTarget(
  settings: ChannelSettingsState,
  capability: ModelCapability,
  modelId: string,
): { ok: true; target: ModelTarget } | { ok: false; error: string } {
  const workflow = settings.comfyui.workflows.find((item) => item.id === modelId);
  if (!workflow) return { ok: false, error: "这个 ComfyUI 工作流已不存在，请到设置里重新添加。" };
  if (!settings.comfyui.baseUrl.trim()) {
    return { ok: false, error: "还没有填写 ComfyUI 地址，请先到设置里填写。" };
  }
  if (!workflow.json.trim()) {
    return { ok: false, error: `工作流「${workflow.name}」还没有贴 JSON，请到设置里补齐。` };
  }
  if (workflow.capability !== capability) {
    return { ok: false, error: `工作流「${workflow.name}」的类型不是当前生成类型，请重新选择模型。` };
  }
  return {
    ok: true,
    target: {
      channelId: "comfyui",
      channelName: "ComfyUI",
      protocol: workflow.capability === "video" ? "comfyui-video" : "comfyui-image",
      baseUrl: settings.comfyui.baseUrl,
      apiKey: COMFYUI_API_KEY,
      workflow: workflow.json,
    },
  };
}

/** 按渠道改写模型清单（云端内置渠道或自定义渠道都支持）。 */
export function mapChannelModels(
  settings: ChannelSettingsState,
  channelId: string,
  map: (models: CatalogModel[]) => CatalogModel[],
): ChannelSettingsState {
  if (isCloudChannel(channelId)) {
    return { ...settings, [channelId]: { ...settings[channelId], models: map(settings[channelId].models) } };
  }
  return {
    ...settings,
    custom: settings.custom.map((channel) =>
      channel.id === channelId ? { ...channel, models: map(channel.models) } : channel,
    ),
  };
}

/** 写回某个渠道里某个模型的设置（云端内置渠道或自定义渠道都支持）。 */
export function updateCatalogModel(
  settings: ChannelSettingsState,
  channelId: string,
  modelId: string,
  patch: (model: CatalogModel) => CatalogModel,
): ChannelSettingsState {
  return mapChannelModels(settings, channelId, (models) =>
    models.map((model) => (model.id === modelId ? patch(model) : model)),
  );
}

/**
 * 从渠道里删掉一个模型。内置模型每次读取都会重新补回来，删了也会出现，
 * 所以这里直接保留它们，真正的删除只作用于拉取和手填的模型。
 */
export function removeCatalogModel(
  settings: ChannelSettingsState,
  channelId: string,
  modelId: string,
): ChannelSettingsState {
  return mapChannelModels(settings, channelId, (models) =>
    models.filter((model) => model.id !== modelId || model.source === "preset"),
  );
}

/** 清空所有渠道里拉取和手填的模型，内置模型保留。 */
export function clearCatalogModels(settings: ChannelSettingsState): ChannelSettingsState {
  const keepPresets = (models: CatalogModel[]) => models.filter((model) => model.source === "preset");
  const cloud = Object.fromEntries(
    CLOUD_CHANNEL_IDS.map((id) => [id, { ...settings[id], models: keepPresets(settings[id].models) }]),
  ) as Record<CloudChannelId, CloudChannelSettings>;
  return {
    ...settings,
    ...cloud,
    custom: settings.custom.map((channel) => ({ ...channel, models: keepPresets(channel.models) })),
  };
}

export function catalogModelName(settings: ChannelSettingsState, channelId: string, modelId: string) {
  if (channelId === "comfyui") {
    return settings.comfyui.workflows.find((workflow) => workflow.id === modelId)?.name || modelId;
  }
  return findCatalogModel(settings, channelId, modelId).model?.name || modelId;
}

export function channelDisplayName(settings: ChannelSettingsState, channelId: string) {
  return catalogChannels(settings).find((item) => item.id === channelId)?.name || channelId;
}
