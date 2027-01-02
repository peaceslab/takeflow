import { MEDIA_PROTOCOLS } from "@/providers/protocols";
import { declaredProtocols } from "./model-routing";
import { capabilityFromModelMeta } from "./model-capability";
import { cleanLimits } from "./video-limits";
import { requireCredentials, normalizeCatalog, type CatalogModel } from "./model-catalog";

export type CustomChannel = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  /** 渠道级开关，关闭后它的模型不再出现在模型选择里，但密钥保留。 */
  enabled: boolean;
  models: CatalogModel[];
};

export function createCustomChannel(): CustomChannel {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `custom-${crypto.randomUUID()}`
      : `custom-${Date.now().toString(36)}`;
  return {
    id,
    name: "自定义渠道",
    baseUrl: "",
    apiKey: "",
    enabled: false,
    models: [],
  };
}

export function customChannelReady(channel?: CustomChannel | null) {
  return Boolean(
    channel?.apiKey.trim() && channel.baseUrl.trim(),
  );
}

export function normalizeCustomChannels(raw: unknown): CustomChannel[] {
  if (!Array.isArray(raw)) return [];
  const channels: CustomChannel[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const channel = normalizeCustomChannel(item);
    if (!channel || seen.has(channel.id)) continue;
    seen.add(channel.id);
    channels.push(channel);
  }
  return channels;
}

function normalizeCustomChannel(raw: unknown): CustomChannel | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Partial<CustomChannel>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!id) return null;
  return requireCredentials({
    id,
    name: cleanName(rec.name),
    baseUrl: typeof rec.baseUrl === "string" ? rec.baseUrl.trim() : "",
    apiKey: typeof rec.apiKey === "string" ? rec.apiKey : "",
    enabled: rec.enabled === true,
    models: normalizeCatalog(rec.models, id, "chat"),
  });
}

function cleanName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  return name || "自定义渠道";
}

export { splitOpenAIBase } from "./upstream";

/** /models 返回里可用来定用途的字段，取值不确定时留空，交给名字猜测。 */
export type FetchedChannelModel = { id: string; protocolHints?: CatalogModel["protocolHints"]; voices?: string[]; type?: string; name?: string; videoCatalog?: import("./video-limits").VideoLimits };

function readModelType(item: unknown): string | undefined {
  if (!item || typeof item !== "object") return undefined;
  const record = item as Record<string, unknown>;
  const metadata = record.metadata as Record<string, unknown> | undefined;
  const architecture = record.architecture as Record<string, unknown> | undefined;
  for (const value of [record.type, record.category, record.model_type, record.modelType, metadata?.category, record.modality]) {
    if (typeof value === "string" && capabilityFromModelMeta(value)) return value.trim().toLowerCase();
  }
  const outputs = record.output_modalities ?? architecture?.output_modalities;
  if (Array.isArray(outputs)) {
    const kinds = outputs.map(value => typeof value === "string" ? value : value?.type);
    return ["video", "image", "audio", "text"].find(kind => kinds.includes(kind));
  }
  return undefined;
}

export function parseOpenAIModels(data: unknown): FetchedChannelModel[] {
  const rec = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const list = Array.isArray(rec?.data)
    ? (rec.data as unknown[])
    : Array.isArray(rec?.models)
      ? (rec.models as unknown[])
      : Array.isArray(data)
        ? (data as unknown[])
        : [];
  const models: FetchedChannelModel[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const id = [item, row.id, row.model_id, row.model_name].find(
      (value): value is string => typeof value === "string" && !!value.trim(),
    )?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const protocolHints = declaredProtocols(row);
    const implied = protocolHints?.length === 1 ? MEDIA_PROTOCOLS.find(item => item.id === protocolHints[0])?.capability : undefined;
    const type = readModelType(item) ?? implied;
    const title = [row.display_name, row.displayName, row.name, row.title].find((value): value is string => typeof value === "string" && !!value.trim());
    const duration = row.supported_durations ?? row.durations ?? (row.fixed_duration != null ? [row.fixed_duration] : undefined);
    const resolutions = row.supported_resolutions ?? row.resolutions ?? (row.fixed_resolution != null ? [row.fixed_resolution] : undefined);
    const videoCatalog = cleanLimits({maxImages:row.max_reference_images,maxVideos:row.max_reference_videos,maxAudios:row.max_reference_audios,sound:row.supports_sound,byResolution:row.by_resolution,resolutions, durations:Array.isArray(duration)?duration.map(value=>typeof value==="string" ? Number(value.replace(/s$/i,"")) : value):undefined, billing:row.billing_unit==="per_request"?"request":row.billing_unit==="per_second"?"second":row.billing_unit});
    models.push({id,...(protocolHints ? {protocolHints} : {}),...(type ? {type} : {}),...(title ? {name:title.trim()} : {}),...(Object.keys(videoCatalog).length ? {videoCatalog} : {})});
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}
