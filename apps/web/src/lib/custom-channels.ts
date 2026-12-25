import { normalizeCatalog, type CatalogModel } from "./model-catalog";

export type CustomChannel = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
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
    models: [],
  };
}

export function customChannelReady(channel?: CustomChannel | null) {
  return Boolean(
    channel?.apiKey.trim() && channel.models.some((model) => model.enabled && model.id.trim()),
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
  return {
    id,
    name: cleanName(rec.name),
    baseUrl: typeof rec.baseUrl === "string" ? rec.baseUrl.trim() : "",
    apiKey: typeof rec.apiKey === "string" ? rec.apiKey : "",
    models: normalizeCatalog(rec.models, id, "chat"),
  };
}

function cleanName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  return name || "自定义渠道";
}

export { splitOpenAIBase } from "./upstream";

export function parseOpenAIModelIds(data: unknown) {
  const rec = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const list = Array.isArray(rec?.data)
    ? rec.data
    : Array.isArray(rec?.models)
      ? rec.models
      : Array.isArray(data)
        ? data
        : [];
  const ids: string[] = [];
  for (const item of list) {
    if (typeof item === "string" && item.trim()) {
      ids.push(item.trim());
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const id = (item as { id?: unknown }).id;
    if (typeof id === "string" && id.trim()) ids.push(id.trim());
  }
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}
