/**
 * Replicate：官方模型走 POST {root}/models/{owner}/{name}/predictions，
 * body 是 { input }，input 按模型最新版本的 OpenAPI schema 组装；
 * 提交后用预测 ID 查 GET {root}/predictions/{id}，output 可能是字符串或字符串数组。
 */
import { errorMessage } from "@/lib/upstream";
import { asRecord, textOf, trimBase } from "./media-utils";
import { buildModelInput, fallbackInput, resolveInputSchema, type MediaIntent } from "./schema-input";
import {
  ProviderError,
  type AudioProvider,
  type ImageProvider,
  type ProviderAuth,
  type TaskStatus,
  type VideoProvider,
} from "./types";

const DEFAULT_BASE = "https://api.replicate.com/v1";

function apiRoot(baseUrl: string) {
  return trimBase(baseUrl) || DEFAULT_BASE;
}

function replicateHeaders(apiKey: string): HeadersInit {
  return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
}

/** 模型 ID 是 owner/name，逐段编码后再拼回去，斜杠才不会被转义。 */
function modelPath(model: string) {
  return model
    .split("/")
    .map((segment) => encodeURIComponent(segment.trim()))
    .filter(Boolean)
    .join("/");
}

function predictionStatus(value: string): TaskStatus {
  const status = value.toLowerCase();
  if (status === "succeeded") return "completed";
  if (status === "failed" || status === "canceled" || status === "cancelled") return "failed";
  if (status === "processing") return "processing";
  return "queued";
}

function predictionError(record: Record<string, unknown>) {
  const error = record.error;
  if (typeof error === "string" && error.trim()) return error.trim();
  return textOf(asRecord(error)?.message) || textOf(record.detail) || "Replicate 生成失败";
}

/** output 可能是字符串、字符串数组，或带 url 的对象。 */
function outputUrls(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(outputUrls);
  const record = asRecord(value);
  const url = textOf(record?.url) || textOf(record?.href);
  return url ? [url] : [];
}

async function readPrediction(auth: ProviderAuth, id: string) {
  const response = await fetch(`${apiRoot(auth.baseUrl)}/predictions/${encodeURIComponent(id)}`, {
    headers: replicateHeaders(auth.apiKey),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ProviderError(errorMessage(data, response.status), response.status);
  return asRecord(data) || {};
}

function predictionTarget(auth: ProviderAuth, model: string) {
  const [name, version, ...extra] = model.split(":");
  if (extra.length || (version !== undefined && !/^[a-zA-Z0-9_-]+$/.test(version))) {
    throw new ProviderError("Replicate 模型版本无效，请填写 owner/name 或 owner/name:version", 400);
  }
  const root = apiRoot(auth.baseUrl);
  const base = `${root}/models/${modelPath(name)}`;
  return {
    version,
    schema: version ? `${base}/versions/${version}` : base,
    submit: version ? `${root}/predictions` : `${base}/predictions`,
  };
}

async function buildInput(auth: ProviderAuth, model: string, intent: MediaIntent) {
  const target = predictionTarget(auth, model);
  const data = await fetch(target.schema, {
    headers: replicateHeaders(auth.apiKey),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  }).then(response => response.ok ? response.json() : null).catch(() => null);
  const schema = resolveInputSchema((target.version ? data : data?.latest_version)?.openapi_schema);
  return schema ? buildModelInput(schema, intent) : fallbackInput(intent);
}

async function submit(auth: ProviderAuth, model: string, input: Record<string, unknown>) {
  const target = predictionTarget(auth, model);
  const response = await fetch(target.submit, {
    method: "POST",
    headers: replicateHeaders(auth.apiKey),
    body: JSON.stringify({ input, version: target.version }),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  const id = textOf(asRecord(data)?.id);
  if (data?.error || predictionStatus(textOf(data?.status)) === "failed") throw new ProviderError(predictionError(data));
  if (!response.ok || !id) {
    throw new ProviderError(
      response.ok ? "Replicate 没有返回任务 ID" : errorMessage(data, response.status),
      response.ok ? 502 : response.status,
    );
  }
  return id;
}

function pollResult(record: Record<string, unknown>) {
  const status = predictionStatus(textOf(record.status));
  if (status === "failed" || record.error) return { status: "failed", error: predictionError(record) } as const;
  if (status !== "completed") return { status } as const;
  return { status, urls: outputUrls(record.output) } as const;
}

export const replicateImage: ImageProvider<"replicate-image"> = {
  id: "replicate-image",
  capability: "image",

  async generate(auth, request) {
    const intent: MediaIntent = {
      prompt: request.prompt,
      references: request.references,
      ratio: request.ratio,
      resolution: request.resolution,
      mode: request.references.length ? "image-to-image" : "text-to-image",
    };
    const input = await buildInput(auth, request.model, intent);
    return { images: [], taskId: await submit(auth, request.model, input) };
  },

  async query(auth, taskId) {
    const result = pollResult(await readPrediction(auth, taskId));
    if (result.status === "failed") return { status: "failed", error: result.error };
    if (result.status !== "completed") return { status: result.status };
    if (!result.urls.length) return { status: "failed", error: "Replicate 没有返回图片" };
    return { status: "completed", images: result.urls };
  },
};

export const replicateVideo: VideoProvider<"replicate-video"> = {
  id: "replicate-video",
  capability: "video",

  async create(auth, request) {
    const intent: MediaIntent = {
      prompt: request.prompt,
      references: request.mode === "text-to-video" ? [] : request.images,
      ratio: request.ratio,
      resolution: request.resolution,
      duration: request.duration,
      mode: request.mode,
    };
    const input = await buildInput(auth, request.model, intent);
    return { taskId: await submit(auth, request.model, input) };
  },

  async query(auth, taskId) {
    const result = pollResult(await readPrediction(auth, taskId));
    if (result.status === "failed") return { status: "failed", error: result.error };
    if (result.status !== "completed") return { status: result.status };
    if (!result.urls.length) return { status: "failed", error: "Replicate 没有返回视频" };
    return { status: "completed", videos: [result.urls[0]] };
  },
};

export const replicateAudio: AudioProvider<"replicate-audio"> = {
  id: "replicate-audio",
  capability: "audio",

  async create(auth, request) {
    const intent: MediaIntent = {
      prompt: request.prompt,
      references: [],
      ratio: "1:1",
      resolution: "1K",
      speech: true,
      voice: request.voice,
    };
    const input = await buildInput(auth, request.model, intent);
    return { taskId: await submit(auth, request.model, input) };
  },

  async query(auth, taskId) {
    const result = pollResult(await readPrediction(auth, taskId));
    if (result.status === "failed") return { status: "failed", error: result.error };
    if (result.status !== "completed") return { status: result.status };
    if (!result.urls.length) return { status: "failed", error: "Replicate 没有返回音频" };
    return { status: "completed", audio: result.urls[0] };
  },
};

/** 设置页测试连接：读账号信息，只验证密钥。 */
export async function testReplicate(auth: ProviderAuth) {
  const response = await fetch(`${apiRoot(auth.baseUrl)}/account`, {
    headers: { Authorization: `Bearer ${auth.apiKey}` },
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ProviderError(errorMessage(data, response.status), response.status);
  }
}
