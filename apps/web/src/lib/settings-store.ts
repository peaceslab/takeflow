import { CHANNELS, CLOUD_CHANNEL_IDS, type CloudChannelId } from "./channels";
import { normalizeCustomChannels, type CustomChannel } from "./custom-channels";
import { MANJU_ORIGIN } from "./manju";
import { normalizeCatalog, type CatalogModel } from "./model-catalog";
import { OLLAMA_DEFAULT_BASE_URL, type OllamaLocalModel } from "./ollama";
import { persistedSetting } from "./persisted-setting";

const LEGACY_STORAGE_KEY = "takeflow.channels";
export const CHANNELS_CHANGED_EVENT = "takeflow-channels-changed";

export type { CloudChannelId } from "./channels";

/** 漫剧猫、火山方舟这类填地址和 Key 的云端渠道。 */
export type CloudChannelSettings = {
  baseUrl: string;
  apiKey: string;
  models: CatalogModel[];
};

export type OllamaSettings = {
  baseUrl: string;
  models: OllamaLocalModel[];
  lastOkAt?: number;
};

export type ChannelSettingsState = Record<CloudChannelId, CloudChannelSettings> & {
  ollama: OllamaSettings;
  custom: CustomChannel[];
};

function defaultBaseUrl(id: CloudChannelId) {
  if (id === "manju") return MANJU_ORIGIN;
  return CHANNELS.find((channel) => channel.id === id)?.defaultBaseUrl || "";
}

function cloudDefaults() {
  return Object.fromEntries(
    CLOUD_CHANNEL_IDS.map((id) => [id, { baseUrl: defaultBaseUrl(id), apiKey: "", models: normalizeCatalog(undefined, id) }]),
  ) as Record<CloudChannelId, CloudChannelSettings>;
}

export const DEFAULT_SETTINGS: ChannelSettingsState = {
  ...cloudDefaults(),
  ollama: {
    baseUrl: OLLAMA_DEFAULT_BASE_URL,
    models: [],
  },
  custom: [],
};

function normalizeCloud(raw: Partial<CloudChannelSettings> | undefined, id: CloudChannelId): CloudChannelSettings {
  return {
    baseUrl: raw?.baseUrl?.trim() || DEFAULT_SETTINGS[id].baseUrl,
    apiKey: raw?.apiKey || "",
    models: normalizeCatalog(raw?.models, id),
  };
}

function normalizeChannelSettings(raw: unknown): ChannelSettingsState {
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const parsed = raw as Partial<ChannelSettingsState>;
  const ollama = {
    ...DEFAULT_SETTINGS.ollama,
    ...parsed.ollama,
    models: Array.isArray(parsed.ollama?.models) ? parsed.ollama.models : [],
  };
  if (!ollama.baseUrl.trim()) {
    ollama.baseUrl = DEFAULT_SETTINGS.ollama.baseUrl;
  }
  const cloud = Object.fromEntries(CLOUD_CHANNEL_IDS.map((id) => [id, normalizeCloud(parsed[id], id)])) as Record<
    CloudChannelId,
    CloudChannelSettings
  >;
  return {
    ...cloud,
    ollama,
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
  return settings.ollama.models.length > 0 || Boolean(settings.ollama.lastOkAt);
}

export function manjuReady(settings: ChannelSettingsState = loadChannelSettings()) {
  return Boolean(settings.manju.apiKey.trim());
}

export function arkReady(settings: ChannelSettingsState = loadChannelSettings()) {
  return Boolean(settings.ark.apiKey.trim());
}
