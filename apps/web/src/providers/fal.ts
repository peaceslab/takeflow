/**
 * fal.ai：所有模型共用一套队列接口。
 * 提交 POST {queue}/{owner}/{model}，响应里带回 status_url / response_url，
 * 把这两个地址编码进任务号，查询时直接用它们取状态和结果（模型路径含子路径时不能自己拼，会 405）。
 * 请求体按模型自己的 OpenAPI schema 组装，拉不到 schema 时退回 prompt + image_url。
 */
import { errorMessage } from "@/lib/upstream";
import { asList, asRecord, textOf, trimBase } from "./media-utils";
import { buildModelInput, fallbackInput, resolveInputSchema, buildFalVideo, type MediaIntent } from "./schema-input";
import {
  ProviderError,
  type AudioProvider,
  type ImageProvider,
  type ProviderAuth,
  type TaskStatus,
  type VideoProvider,
} from "./types";

const DEFAULT_QUEUE_BASE = "https://queue.fal.run";
/** 模型输入 schema：无鉴权也能读。 */
const SCHEMA_ENDPOINT = "https://fal.ai/api/openapi/queue/openapi.json";
/** 模型目录：测试连接和拉取列表共用。 */
const MODELS_ENDPOINT = "https://api.fal.ai/v1/models";

function queueRoot(baseUrl: string) {
  return trimBase(baseUrl) || DEFAULT_QUEUE_BASE;
}

function authHeaders(apiKey: string): HeadersInit {
  return { Authorization: `Key ${apiKey}` };
}

function jsonHeaders(apiKey: string): HeadersInit {
  return { ...authHeaders(apiKey), "Content-Type": "application/json" };
}

type FalRef = { status: string; response: string };

/** fal 的 status/response 地址是完整 URL，含 "/"，直接塞进任务号会歧义，改存 base64。 */
function encodeRef(ref: FalRef) {
  return `fal:${Buffer.from(JSON.stringify(ref)).toString("base64url")}`;
}

function decodeRef(taskId: string): FalRef {
  const raw = taskId.startsWith("fal:") ? taskId.slice(4) : taskId;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<FalRef>;
    if (typeof parsed.status === "string" && typeof parsed.response === "string") {
      return { status: parsed.status, response: parsed.response };
    }
  } catch {
    // 落到下面的统一报错
  }
  throw new ProviderError("fal 任务号无效，请重新生成", 400);
}

function falError(record: Record<string, unknown> | null) {
  const detail = record?.detail ?? record?.error ?? record?.message;
  if (Array.isArray(detail)) {
    const messages = detail.map(item => {
      const row = asRecord(item);
      return [asList(row?.loc).join("."), textOf(row?.msg)].filter(Boolean).join(" ");
    }).filter(Boolean);
    if (messages.length) return messages.join("，");
  }
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  return textOf(asRecord(detail)?.message) || "fal 生成失败";
}

/** 提交任务，返回编码后的任务号。 */
async function submit(auth: ProviderAuth, model: string, input: Record<string, unknown>) {
  const response = await fetch(`${queueRoot(auth.baseUrl)}/${model}`, {
    method: "POST",
    headers: jsonHeaders(auth.apiKey),
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ProviderError(Array.isArray(data?.detail) ? falError(data) : errorMessage(data, response.status), response.status);
  }
  const record = asRecord(data);
  if (record?.error) throw new ProviderError(falError(record));
  const status = textOf(record?.status_url);
  const result = textOf(record?.response_url);
  if (!status || !result) {
    const requestId = textOf(record?.request_id);
    const parts = model.split("/");
    const depth = ["workflows", "comfy"].includes(parts[0]) ? 3 : 2;
    const app = parts.slice(0, depth);
    if (!requestId || app.length < depth || app.some(part => !part)) throw new ProviderError("fal 没有返回任务地址", 502);
    const base = `${queueRoot(auth.baseUrl)}/${app.join("/")}/requests/${encodeURIComponent(requestId)}`;
    return encodeRef({ status: `${base}/status`, response: base });
  }
  return encodeRef({ status, response: result });
}

async function readStatus(auth: ProviderAuth, ref: FalRef) {
  const origin=new URL(queueRoot(auth.baseUrl)).origin;
  if([ref.status,ref.response].some(url=>new URL(url).origin!==origin))throw new ProviderError("fal 返回的任务域名与队列不匹配",400);
  const response = await fetch(ref.status, { headers: authHeaders(auth.apiKey), cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ProviderError(errorMessage(data, response.status), response.status);
  const record = asRecord(data) || {};
  const raw = textOf(record.status).toUpperCase();
  if (record.error || raw === "CANCELED") return { status: "failed" as const, record };
  const status: TaskStatus =
    raw === "COMPLETED"
      ? "completed"
      : raw === "IN_PROGRESS"
        ? "processing"
        : raw === "FAILED" || raw === "ERROR" || raw === "CANCELLED"
          ? "failed"
          : "queued";
  return { status, record };
}

async function readResult(auth: ProviderAuth, ref: FalRef) {
  const response = await fetch(ref.response, { headers: authHeaders(auth.apiKey), cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ProviderError(errorMessage(data, response.status), response.status);
  return asRecord(data) || {};
}

function urlOf(value: unknown) {
  if (typeof value === "string") return value.trim();
  return textOf(asRecord(value)?.url);
}

/** 各模型的出图字段不一致，常见写法都收一遍。 */
function imagesOf(record: Record<string, unknown>) {
  const urls: string[] = [];
  const push = (value: unknown) => {
    const url = urlOf(value);
    if (url) urls.push(url);
  };
  push(record.image);
  push(record.image_url);
  for (const item of [...asList(record.images), ...asList(record.output)]) push(item);
  return [...new Set(urls)];
}

function videoOf(record: Record<string, unknown>) {
  return urlOf(record.video) || urlOf(record.video_url) || asList(record.videos).map(urlOf).find(Boolean) || "";
}

function audioOf(record: Record<string, unknown>) {
  return urlOf(record.audio) || urlOf(record.audio_url) || urlOf(record.audio_file) || urlOf(record.output) || "";
}

/** 读模型自己的输入 schema 组装请求体，拉不到就退回通用字段。 */
export async function falSchema(model:string){
  try {
    const response = await fetch(`${SCHEMA_ENDPOINT}?endpoint_id=${encodeURIComponent(model)}`, {
      signal:AbortSignal.timeout(8000),
      next:{revalidate:3600},
    });
    if (response.ok) {
      const doc = await response.json().catch(() => null);
      const schema = resolveInputSchema(doc);
      if (schema) return schema;
    }
  } catch {
    // 退回通用字段
  }
  return null;
}
async function buildInput(_auth: ProviderAuth, model: string, intent: MediaIntent) {
 const schema=await falSchema(model);
 if(intent.duration){
   if(!schema)throw new ProviderError("fal 输入规格暂时不可用，未提交视频任务，请稍后重试",503);
   try{return buildFalVideo(schema,intent)}catch(e){throw new ProviderError(e instanceof Error?e.message:"fal 参数无效",400)}
 }
 if(schema)return buildModelInput(schema,intent);
 return fallbackInput(intent);
}

/** Only expand family IDs with documented task endpoints. Preserve explicit paths and custom owners. */
function imageEndpoint(model: string, editing: boolean) {
  if (model === "fal-ai/bytedance/seedream/v4" || model === "fal-ai/bytedance/seedream/v4.5") {
    return model + (editing ? "/edit" : "/text-to-image");
  }
  if (editing && model === "fal-ai/nano-banana") return model + "/edit";
  return model;
}

export const falImage: ImageProvider<"fal-image"> = {
  id: "fal-image",
  capability: "image",

  async generate(auth, request) {
    const intent: MediaIntent = {
      prompt: request.prompt,
      references: request.references,
      ratio: request.ratio,
      resolution: request.resolution,
      mode: request.references.length ? "image-to-image" : "text-to-image",
    };
    const endpoint = imageEndpoint(request.model, request.references.length > 0);
    const input = await buildInput(auth, endpoint, intent);
    return { images: [], taskId: await submit(auth, endpoint, input) };
  },

  async query(auth, taskId) {
    const ref = decodeRef(taskId);
    const state = await readStatus(auth, ref);
    if (state.status === "failed") return { status: "failed", error: falError(state.record) };
    if (state.status !== "completed") return { status: state.status };
    const record = await readResult(auth, ref);
    if (record.error || Array.isArray(record.detail)) return { status: "failed", error: falError(record) };
    const images = imagesOf(record);
    if (!images.length) return { status: "failed", error: falError(record) || "fal 没有返回图片" };
    return { status: "completed", images };
  },
};

export const falVideo: VideoProvider<"fal-video"> = {
  id: "fal-video",
  capability: "video",

  async create(auth, request) {
    const intent: MediaIntent = {
      prompt: request.prompt,
      references: request.mode === "text-to-video" ? [] : request.images,
      ratio: request.ratio,
      resolution: request.resolution,
      duration: request.duration,
      videos:request.videos,audios:request.audios,hasSound:request.hasSound,
      mode: request.mode,
    };
    const input = await buildInput(auth, request.model, intent);
    return { taskId: await submit(auth, request.model, input) };
  },

  async query(auth, taskId) {
    const ref = decodeRef(taskId);
    const state = await readStatus(auth, ref);
    if (state.status === "failed") return { status: "failed", error: falError(state.record) };
    if (state.status !== "completed") return { status: state.status };
    const record = await readResult(auth, ref);
    if (record.error || Array.isArray(record.detail)) return { status: "failed", error: falError(record) };
    const video = videoOf(record);
    if (!video) return { status: "failed", error: falError(record) || "fal 没有返回视频" };
    return { status: "completed", videos: [video] };
  },
};

export const falAudio: AudioProvider<"fal-audio"> = {
  id: "fal-audio",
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
    const ref = decodeRef(taskId);
    const state = await readStatus(auth, ref);
    if (state.status === "failed") return { status: "failed", error: falError(state.record) };
    if (state.status !== "completed") return { status: state.status };
    const record = await readResult(auth, ref);
    if (record.error || Array.isArray(record.detail)) return { status: "failed", error: falError(record) };
    const audio = audioOf(record);
    if (!audio) return { status: "failed", error: falError(record) || "fal 没有返回音频" };
    return { status: "completed", audio };
  },
};

/** 设置页测试连接：读一页模型目录，只验证密钥。 */
export async function testFal(auth: ProviderAuth) {
  const response = await fetch(`${MODELS_ENDPOINT}?limit=1`, {
    headers: authHeaders(auth.apiKey),
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ProviderError(errorMessage(data, response.status), response.status);
  }
}
