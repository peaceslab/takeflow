import { extractManjuTaskId, manjuError, manjuHeaders, manjuPayload, splitManjuBase } from "@/lib/manju";
import { ProviderError, type AudioProvider, type ImageProvider, type ProviderAuth, type TaskStatus, type VideoProvider } from "./types";

const DONE = ["success", "succeeded", "completed", "complete", "done"];
const FAILED = ["failed", "failure", "error", "cancelled", "canceled"];

function textOf(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isOkCode(code: unknown) {
  return code == null || code === 200 || code === 0;
}

async function submit(auth: ProviderAuth, payload: Record<string, unknown>) {
  const { v1 } = splitManjuBase(auth.baseUrl);
  const response = await fetch(`${v1}/media/generate`, {
    method: "POST",
    headers: manjuHeaders(auth.apiKey),
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  const taskId = extractManjuTaskId(data);
  if (!response.ok || !isOkCode(manjuPayload(data)?.code) || !taskId) {
    throw new ProviderError(
      manjuError(data, response.status) || "渠道没有返回任务 ID",
      response.ok ? 502 : response.status,
    );
  }
  return taskId;
}

type MediaStatus = { status: TaskStatus; record: Record<string, unknown>; error: string };

/** 图片和视频共用同一个状态接口，结果字段不同，由调用方各自取。 */
async function status(auth: ProviderAuth, taskId: string, hasResult: (record: Record<string, unknown>) => boolean) {
  const { v1 } = splitManjuBase(auth.baseUrl);
  const response = await fetch(`${v1}/media/status?task_id=${encodeURIComponent(taskId)}`, {
    headers: manjuHeaders(auth.apiKey),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  const record = manjuPayload(data);
  if (!response.ok || !record) {
    throw new ProviderError(manjuError(data, response.status), response.ok ? 502 : response.status);
  }
  if (!isOkCode(record.code)) {
    return { status: "failed", record, error: manjuError(data, response.status) } satisfies MediaStatus;
  }

  const state = textOf(record.state).toLowerCase();
  const statusText = textOf(record.status).toLowerCase();
  const nested = asRecord(record.error);
  const error = textOf(record.error) || textOf(nested?.message) || textOf(nested?.msg);
  const done = DONE.includes(state) || DONE.includes(statusText);
  const failed = FAILED.includes(state) || FAILED.includes(statusText);
  const final = record.is_final === true || done || failed;
  const ready = hasResult(record);

  let next: TaskStatus;
  if (failed || (final && !ready && (Boolean(error) || !done))) next = "failed";
  else if (ready && final) next = "completed";
  else if (state === "running" || statusText === "running" || statusText.includes("process")) next = "processing";
  else next = "queued";
  return { status: next, record, error: error || manjuError(data, response.status) } satisfies MediaStatus;
}

function pushUrl(urls: string[], value: unknown) {
  const text = textOf(value);
  if (text) {
    urls.push(text);
    return;
  }
  const record = asRecord(value);
  const nested = textOf(record?.url) || textOf(record?.image_url);
  if (nested) urls.push(nested);
}

function imageUrls(record: Record<string, unknown>) {
  const urls: string[] = [];
  pushUrl(urls, record.result_url);
  pushUrl(urls, record.image_url);
  pushUrl(urls, record.url);
  for (const key of ["images", "image_urls", "results"]) {
    const list = record[key];
    if (Array.isArray(list)) list.forEach((item) => pushUrl(urls, item));
  }
  return [...new Set(urls)];
}

function videoUrl(record: Record<string, unknown>) {
  const content = asRecord(record.content);
  return textOf(record.result_url) || textOf(content?.video_url) || textOf(asRecord(content?.video_url)?.url);
}

function audioUrl(record: Record<string, unknown>) {
  const content = asRecord(record.content);
  return (
    textOf(record.result_url) ||
    textOf(record.audio_url) ||
    textOf(record.url) ||
    textOf(content?.audio_url) ||
    textOf(asRecord(content?.audio_url)?.url)
  );
}

/** 漫剧猫等中转的统一媒体接口：提交拿任务 ID，再查状态。 */
export const mediaImage: ImageProvider<"media-image"> = {
  id: "media-image",
  capability: "image",

  async generate(auth, request) {
    const references = request.references.slice(0, 14);
    const taskId = await submit(auth, {
      model: request.model,
      prompt: request.prompt,
      params: {
        resolution: request.resolution,
        ratio: request.ratio,
        ...(references.length ? { images: references } : {}),
      },
    });
    return { images: [], taskId };
  },

  async query(auth, taskId) {
    const result = await status(auth, taskId, (record) => imageUrls(record).length > 0);
    if (result.status === "failed") return { status: "failed", error: result.error || "生图失败" };
    if (result.status === "completed") return { status: "completed", images: imageUrls(result.record) };
    return { status: result.status };
  },
};

export type { AudioProvider };

/** 漫剧猫等媒体接口的文字转语音：提交任务后轮询，结果在 result_url。 */
export const mediaAudio: AudioProvider<"media-audio"> = {
  id: "media-audio",
  capability: "audio",

  async create(auth, request) {
    const voice = request.voice?.trim();
    const taskId = await submit(auth, {
      model: request.model,
      prompt: request.prompt,
      params: {
        format: "mp3",
        ...(voice ? { voice_id: voice } : {}),
      },
    });
    return { taskId };
  },

  async query(auth, taskId) {
    const result = await status(auth, taskId, (record) => Boolean(audioUrl(record)));
    if (result.status === "failed") return { status: "failed", error: result.error || "语音生成失败" };
    if (result.status === "completed") return { status: "completed", audio: audioUrl(result.record) };
    return { status: result.status };
  },
};

export const mediaVideo: VideoProvider<"media-video"> = {
  id: "media-video",
  capability: "video",

  async create(auth, request) {
    const shouldOmitDuration =
      request.omitDuration ||
      request.billing === "request" ||
      /-fixed(?=-|$)/i.test(request.model);
    const params: Record<string, unknown> = {
      resolution: request.resolution,
      ratio: request.ratio,
      ...(request.mode ? { mode: request.mode } : {}),
      ...(request.mode !== "text-to-video" && request.images.length ? { images: request.images } : {}),
    };
    if (
      !shouldOmitDuration &&
      typeof request.duration === "number" &&
      request.duration > 0
    ) {
      params.duration = request.duration;
    }
    const taskId = await submit(auth, {
      model: request.model,
      prompt: request.prompt,
      params,
    });
    return { taskId };
  },

  async query(auth, taskId) {
    const result = await status(auth, taskId, (record) => Boolean(videoUrl(record)));
    const progress = textOf(result.record.progress) || undefined;
    if (result.status === "failed") return { status: "failed", error: result.error || "视频生成失败" };
    if (result.status === "completed") return { status: "completed", videos: [videoUrl(result.record)], progress };
    return { status: result.status, progress };
  },
};
