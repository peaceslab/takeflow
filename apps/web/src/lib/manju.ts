export const MANJU_ORIGIN = "https://api.lingkeai.ai";

export function splitManjuBase(baseUrl?: string) {
  const trimmed = (baseUrl || MANJU_ORIGIN).trim().replace(/\/+$/, "");
  const origin = trimmed.replace(/\/v1$/, "") || MANJU_ORIGIN;
  const v1 = trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
  return { origin, v1 };
}

export function manjuHeaders(apiKey: string, extra?: HeadersInit): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function unwrapErrorText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return raw;
  try {
    const nested = manjuError(JSON.parse(trimmed), 0);
    return nested && nested !== "渠道返回 0" ? nested : raw;
  } catch {
    return raw;
  }
}

export function manjuError(data: unknown, status: number) {
  const rec = asRecord(data);
  if (!rec) return `渠道返回 ${status}`;
  const nested = asRecord(rec.error);
  const raw =
    (typeof rec.error === "string" && rec.error) ||
    (typeof nested?.message === "string" && nested.message) ||
    (typeof rec.msg === "string" && rec.msg) ||
    (typeof rec.message === "string" && rec.message) ||
    "";
  return raw ? unwrapErrorText(raw) : `渠道返回 ${rec.code ?? status}`;
}

export function manjuPayload(data: unknown) {
  const rec = asRecord(data);
  if (!rec) return null;
  const nested = asRecord(rec.data);
  return nested ? { ...rec, ...nested } : rec;
}

export function extractManjuTaskId(data: unknown) {
  const rec = manjuPayload(data);
  if (!rec) return undefined;
  const direct = rec.task_id ?? rec.taskId;
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  if (typeof direct === "number" && Number.isFinite(direct)) return String(direct);
  const ids = rec["任务ids"];
  if (Array.isArray(ids) && ids.length > 0) {
    const first = ids[0];
    if (typeof first === "string" && first.trim()) return first.trim();
    if (typeof first === "number" && Number.isFinite(first)) return String(first);
  }
  return undefined;
}
