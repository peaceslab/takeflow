export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434";

export type OllamaLocalModel = {
  enabled?: boolean;
  id: string;
  name: string;
  size?: number;
  parameterSize?: string;
  family?: string;
};

export function splitOllamaBase(baseUrl?: string) {
  const raw = (baseUrl || OLLAMA_DEFAULT_BASE_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Ollama 地址无效，请填写 http://127.0.0.1:11434 这类完整 URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Ollama 地址只支持 http 或 https");
  }
  const origin = `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, "");
  return { origin, v1: `${origin}/v1` };
}

export function formatOllamaSize(bytes?: number) {
  if (!bytes || bytes <= 0) return "";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb >= 10 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  return `${Math.max(1, Math.round(mb))} MB`;
}

export function normalizeOllamaModels(raw: unknown): OllamaLocalModel[] {
  const list = Array.isArray((raw as { models?: unknown })?.models)
    ? ((raw as { models: unknown[] }).models)
    : Array.isArray(raw)
      ? raw
      : [];
  const models: OllamaLocalModel[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      name?: string;
      model?: string;
      size?: number;
      details?: { parameter_size?: string; family?: string };
    };
    const id = (row.name || row.model || "").trim();
    if (!id) continue;
    models.push({
      id,
      name: id,
      size: typeof row.size === "number" ? row.size : undefined,
      parameterSize: row.details?.parameter_size,
      family: row.details?.family,
    });
  }
  return models;
}
