export function splitOpenAIBase(baseUrl?: string) {
  const raw = (baseUrl || "").trim();
  if (!raw) throw new Error("请填写 Base URL");
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Base URL 无效，请填写 https:// 开头的完整地址");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Base URL 只支持 http 或 https");
  }
  if (parsed.username || parsed.password) {
    throw new Error("请把密钥填在 API Key，不要写进地址");
  }
  const path = parsed.pathname.replace(/\/+$/, "");
  const origin = `${parsed.protocol}//${parsed.host}`;
  const root = path ? `${origin}${path}` : `${origin}/v1`;
  return { origin, v1: root };
}

export function bearerHeaders(apiKey: string, extra?: HeadersInit): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    ...extra,
  };
}

export function errorMessage(data: unknown, status: number) {
  if (data && typeof data === "object") {
    const record = data as {
      error?: { message?: string; detail?: string } | string;
      msg?: string;
      message?: string;
      detail?: string;
    };
    const raw = [
      typeof record.error === "string" ? record.error : record.error?.message,
      typeof record.error === "object" ? record.error?.detail : undefined,
      record.message, record.detail, record.msg,
    ].find((value): value is string => typeof value === "string" && !!value.trim())?.trim() || "";
    if (/panic/i.test(raw)) {
      return `渠道内部出错，请换模型或稍后重试（${raw}）`;
    }
    return raw || `渠道返回 ${status}`;
  }
  return `渠道返回 ${status}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function extractTaskId(data: unknown): string | undefined {
  const rec = asRecord(data);
  if (!rec) return undefined;

  for (const key of ["id", "task_id", "taskId", "job_id", "jobId", "request_id"]) {
    const value = rec[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }

  const task = extractTaskId(rec.task);
  if (task) return task;

  if (!Array.isArray(rec.data)) {
    const nested = extractTaskId(rec.data);
    if (nested) return nested;
  }

  return undefined;
}

export function normalizeJobStatus(
  value: unknown,
): "queued" | "processing" | "completed" | "failed" | undefined {
  if (typeof value !== "string") return undefined;
  const status = value.toLowerCase().replace(/[\s-]+/g, "_");
  if (["queued", "pending", "submitted", "created"].includes(status)) {
    return "queued";
  }
  if (["processing", "running", "in_progress", "generating"].includes(status)) {
    return "processing";
  }
  if (["completed", "complete", "success", "succeed", "succeeded", "done", "finished"].includes(status)) {
    return "completed";
  }
  if (["failed", "failure", "error", "cancelled", "canceled", "expired"].includes(status)) {
    return "failed";
  }
  return undefined;
}

export function extractJobStatus(data: unknown) {
  const rec = asRecord(data);
  if (!rec) return undefined;
  return (
    normalizeJobStatus(rec.status) ||
    normalizeJobStatus(asRecord(rec.task)?.status) ||
    normalizeJobStatus(asRecord(rec.data)?.status)
  );
}

function pushImageUrl(value: unknown, out: string[]) {
  if (typeof value !== "string" || !value.trim()) return;
  const url = value.trim();
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("/") ||
    url.startsWith("data:image/")
  ) {
    out.push(url);
  }
}

function collectImagesFromText(text: string, out: string[]) {
  const markdown = text.matchAll(/!\[[^\]]*]\((https?:\/\/[^)\s]+|data:image\/[^\s)]+)\)/g);
  for (const match of markdown) pushImageUrl(match[1], out);
  const dataUrls = text.matchAll(/(data:image\/[a-zA-Z+]+;base64,[A-Za-z0-9+/=]+)/g);
  for (const match of dataUrls) pushImageUrl(match[1], out);
}

function collectImages(value: unknown, out: string[], depth = 0) {
  if (!value || depth > 5) return;
  if (typeof value === "string") {
    pushImageUrl(value, out);
    collectImagesFromText(value, out);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectImages(item, out, depth + 1));
    return;
  }

  const rec = asRecord(value);
  if (!rec) return;

  pushImageUrl(rec.url, out);
  pushImageUrl(rec.imageUrl, out);
  pushImageUrl(rec.image_url, out);
  pushImageUrl(asRecord(rec.image_url)?.url, out);
  pushImageUrl(rec.image, out);
  if (typeof rec.content === "string") collectImagesFromText(rec.content, out);
  if (typeof rec.b64_json === "string" && rec.b64_json) {
    out.push(`data:image/png;base64,${rec.b64_json}`);
  }
  pushInlineImage(rec.inline_data || rec.inlineData, out);

  collectImages(rec.data, out, depth + 1);
  collectImages(rec.images, out, depth + 1);
  collectImages(rec.imageUrls, out, depth + 1);
  collectImages(rec.image_urls, out, depth + 1);
  collectImages(rec.urls, out, depth + 1);
  collectImages(rec.output, out, depth + 1);
  collectImages(rec.result, out, depth + 1);
  collectImages(rec.task, out, depth + 1);
  collectImages(rec.choices, out, depth + 1);
  collectImages(rec.message, out, depth + 1);
  collectImages(rec.content, out, depth + 1);
  collectImages(rec.candidates, out, depth + 1);
  collectImages(rec.parts, out, depth + 1);
}

function pushInlineImage(value: unknown, out: string[]) {
  const rec = asRecord(value);
  if (!rec || typeof rec.data !== "string" || !rec.data) return;
  if (rec.data.startsWith("data:image/")) {
    out.push(rec.data);
    return;
  }
  const mime =
    (typeof rec.mime_type === "string" && rec.mime_type) ||
    (typeof rec.mimeType === "string" && rec.mimeType) ||
    "image/png";
  out.push(`data:${mime};base64,${rec.data}`);
}

export function extractImages(data: unknown, origin: string): string[] {
  const urls: string[] = [];
  collectImages(data, urls);
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const url of urls) {
    const abs = url.startsWith("/") ? `${origin.replace(/\/$/, "")}${url}` : url;
    if (seen.has(abs)) continue;
    seen.add(abs);
    resolved.push(abs);
  }
  return resolved;
}
