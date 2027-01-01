import { CHANNELS, CLOUD_CHANNEL_IDS, type CloudChannelId } from "./channels";
import { COMFYUI_DEFAULT_BASE_URL, normalizeComfyWorkflows, type ComfyuiWorkflow } from "./comfyui";
import { normalizeCustomChannels, type CustomChannel } from "./custom-channels";
import { MANJU_ORIGIN } from "./manju";
import { requireCredentials, normalizeCatalog, type CatalogModel } from "./model-catalog";
import { OLLAMA_DEFAULT_BASE_URL, type OllamaLocalModel } from "./ollama";
import { persistedSetting } from "./persisted-setting";

const LEGACY_STORAGE_KEY = "takeflow.channels";
export const CHANNELS_CHANGED_EVENT = "takeflow-channels-changed";

export type { CloudChannelId } from "./channels";

/** 漫剧猫、火山方舟这类填地址和 Key 的云端渠道。 */
export type CloudChannelSettings = {
  baseUrl: string;
  apiKey: string;
  /** 渠道级开关，关闭后它的模型不再出现在模型选择里，但密钥保留。 */
  enabled: boolean;
  models: CatalogModel[];
};

export type OllamaSettings = {
  baseUrl: string;
  models: OllamaLocalModel[];
  enabled: boolean;
  lastOkAt?: number;
};

export type ComfyuiSettings = {
  baseUrl: string;
  /** 每条工作流就是模型选择里的一个条目，由用户自己贴 JSON 并标记类型。 */
  workflows: ComfyuiWorkflow[];
  enabled: boolean;
  lastOkAt?: number;
  version?: string;
};

export type ChannelSettingsState = Record<CloudChannelId, CloudChannelSettings> & {
  ollama: OllamaSettings;
  comfyui: ComfyuiSettings;
  custom: CustomChannel[];
};

function defaultBaseUrl(id: CloudChannelId) {
  if (id === "manju") return MANJU_ORIGIN;
  return CHANNELS.find((channel) => channel.id === id)?.defaultBaseUrl || "";
}

function cloudDefaults() {
  return Object.fromEntries(
    CLOUD_CHANNEL_IDS.map((id) => [
      id,
      { baseUrl: defaultBaseUrl(id), apiKey: "", enabled: false, models: normalizeCatalog(undefined, id) },
    ]),
  ) as Record<CloudChannelId, CloudChannelSettings>;
}

export const DEFAULT_SETTINGS: ChannelSettingsState = {
  ...cloudDefaults(),
  ollama: {
    enabled: false,
    baseUrl: OLLAMA_DEFAULT_BASE_URL,
    models: [],
  },
  comfyui: {
    enabled: false,
    baseUrl: COMFYUI_DEFAULT_BASE_URL,
    workflows: [],
  },
  custom: [],
};

function normalizeCloud(raw: Partial<CloudChannelSettings> | undefined, id: CloudChannelId): CloudChannelSettings {
  return requireCredentials({
    baseUrl: raw?.baseUrl?.trim() || DEFAULT_SETTINGS[id].baseUrl,
    apiKey: typeof raw?.apiKey === "string" ? raw.apiKey : "",
    enabled: raw?.enabled === true,
    models: normalizeCatalog(raw?.models, id),
  });
}

function normalizeChannelSettings(raw: unknown): ChannelSettingsState {
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const parsed = raw as Partial<ChannelSettingsState>;
  const ollama = {
    ...DEFAULT_SETTINGS.ollama,
    ...parsed.ollama,
    enabled: Boolean(parsed.ollama?.enabled && parsed.ollama.lastOkAt),
    models: Array.isArray(parsed.ollama?.models) ? parsed.ollama.models : [],
  };
  if (!ollama.baseUrl.trim()) {
    ollama.baseUrl = DEFAULT_SETTINGS.ollama.baseUrl;
  }
  const comfyui = {
    ...DEFAULT_SETTINGS.comfyui,
    ...parsed.comfyui,
    enabled: Boolean(parsed.comfyui?.enabled && parsed.comfyui.lastOkAt),
    workflows: normalizeComfyWorkflows(parsed.comfyui?.workflows),
  };
  if (!comfyui.baseUrl.trim()) {
    comfyui.baseUrl = DEFAULT_SETTINGS.comfyui.baseUrl;
  }
  const cloud = Object.fromEntries(CLOUD_CHANNEL_IDS.map((id) => [id, normalizeCloud(parsed[id], id)])) as Record<
    CloudChannelId,
    CloudChannelSettings
  >;
  return {
    ...cloud,
    ollama,
    comfyui,
    custom: normalizeCustomChannels(parsed.custom),
  };
}

const channelSettings = persistedSetting({
  key: "channels",
  legacyKey: LEGACY_STORAGE_KEY,
  changedEvent: CHANNELS_CHANGED_EVENT,
  normalize: normalizeChannelSettings,
});

export const hydrateChannelSettings = channelSettings.hydrate;

export function loadChannelSettings(): ChannelSettingsState {
  return channelSettings.get();
}

export function saveChannelSettings(next: ChannelSettingsState) {
  return channelSettings.set(next);
}

export function ollamaReady(settings: ChannelSettingsState = loadChannelSettings()) {
  return Boolean(settings.ollama.lastOkAt);
}

/** 记录一次成功的 Ollama 连接：写入本地模型列表和连接时间。 */
export function markOllamaConnected(
  settings: ChannelSettingsState,
  models: OllamaLocalModel[],
): ChannelSettingsState {
  const active = new Set(settings.ollama.models.filter(m => m.enabled).map(m => m.id));
  const refreshed = models.map(model => ({ ...model, enabled: active.has(model.id) }));
  return { ...settings, ollama: { ...settings.ollama, models: refreshed, lastOkAt: Date.now() } };
}

export function comfyuiReady(settings: ChannelSettingsState = loadChannelSettings()) {
  return Boolean(settings.comfyui.lastOkAt);
}

/** 记录一次成功的 ComfyUI 连接：写入版本号和连接时间。 */
export function markComfyuiConnected(settings: ChannelSettingsState, version?: string): ChannelSettingsState {
  return { ...settings, comfyui: { ...settings.comfyui, lastOkAt: Date.now(), version: version || undefined } };
}

export function manjuReady(settings: ChannelSettingsState = loadChannelSettings()) {
  return Boolean(settings.manju.apiKey.trim());
}

export function arkReady(settings: ChannelSettingsState = loadChannelSettings()) {
  return Boolean(settings.ark.apiKey.trim());
}
