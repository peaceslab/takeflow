import {
  bearerHeaders,
  errorMessage,
  extractImages,
  extractJobStatus,
  splitOpenAIBase,
} from "@/lib/upstream";
import { isMjImagine, sizeFromParams } from "@/lib/image-models";
import { asRecord, textOf } from "./media-utils";
import {
  ProviderError,
  type ImageProvider,
  type ImageRequest,
  type ProviderAuth,
} from "./types";

function imaginePrompt(request: ImageRequest) {
  const raw = request.prompt.trim();
  return /(?:^|\s)--(?:ar|aspect)\s+\d+:\d+/i.test(raw) ||
    request.ratio === "1:1"
    ? raw
    : raw + " --ar " + request.ratio;
}

function failure(
  data: unknown,
  status: number,
  model: string,
  requestId?: string | null,
) {
  const record = asRecord(data);
  const nested = asRecord(record?.error ?? asRecord(record?.data)?.error);
  const candidates = [
    nested?.message,
    nested?.detail,
    record?.detail,
    record?.message,
    record?.description,
    record?.failReason,
    errorMessage(data, status),
  ];
  const reason = candidates.find(
    (v): v is string =>
      typeof v === "string" &&
      !!v.trim() &&
      !/^openai_error$/i.test(v.trim()) &&
      v !== "渠道返回 " + status,
  );
  const detail =
    reason ?? "渠道未提供具体原因，请在渠道日志中核对模型权限和接口协议";
  const id = requestId || textOf(record?.request_id);
  return new ProviderError(
    model +
      " 生图失败（HTTP " +
      status +
      "）" +
      detail +
      (id ? " · 请求 ID " + id : ""),
    status >= 400 ? status : 502,
  );
}
function mjRoot(base: string) {
  const { v1 } = splitOpenAIBase(base);
  const root = v1.replace(/\/v1$/, "");
  return root.endsWith("/mj") ? root : root + "/mj";
}
function mjTask(record: Record<string, unknown> | null) {
  const id = textOf(record?.result);
  if ([1, 22].includes(Number(record?.code)) && /^[\w-]+$/.test(id))
    return "mj:" + id;
}
export const mjProxy: ImageProvider<"mj-proxy"> = {
  id: "mj-proxy",
  capability: "image",
  async generate(auth, r) {
    const response = await fetch(mjRoot(auth.baseUrl) + "/submit/imagine", {
      method: "POST",
      headers: bearerHeaders(auth.apiKey, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({ prompt: imaginePrompt(r) }),
    });
    const data = await response.json().catch(() => null);
    const taskId = mjTask(asRecord(data));
    if (!response.ok || !taskId)
      throw failure(
        data,
        response.status,
        r.model,
        response.headers.get("x-request-id"),
      );
    return { images: [], taskId };
  },
  async query(auth, taskId) {
    const response = await fetch(
      mjRoot(auth.baseUrl) +
        "/task/" +
        encodeURIComponent(taskId.replace(/^mj:/, "")) +
        "/fetch",
      { headers: bearerHeaders(auth.apiKey), cache: "no-store" },
    );
    const data = asRecord(await response.json().catch(() => null));
    if (!response.ok || !data) throw failure(data, response.status, "MJ");
    const status = extractJobStatus(data);
    if (status === "failed" || data.failReason || (!status && data.code))
      return {
        status: "failed",
        error: failure(data, response.status, "MJ").message,
      };
    if (status !== "completed") return { status: status ?? "processing" };
    const images = extractImages(data, splitOpenAIBase(auth.baseUrl).origin);
    return images.length
      ? { status, images }
      : { status: "failed", error: "MJ 任务已完成，但渠道未返回图片地址" };
  },
};

export function isToken75GptImage(auth: ProviderAuth, request: Pick<ImageRequest, "model" | "channelId">) {
  if (request.model !== "gpt-image-2") return false;
  // Older clients only send the base URL.
  return request.channelId === "token75" || /^https?:\/\/(?:www\.)?token75\.com(?:[/:]|$)/i.test(auth.baseUrl);
}

// Token75 advertises /v1/images/generations. Never retry a paid create on another endpoint.
export async function generateCatalogImage(
  auth: ProviderAuth,
  request: ImageRequest,
) {
  const { origin, v1 } = splitOpenAIBase(auth.baseUrl);
  const { model, prompt, references } = request;
  const mj = isMjImagine(model);
  const body = mj
    ? { model, prompt: imaginePrompt(request) }
    : {
        model,
        prompt,
        ...(model === "gpt-image-2" ? {
          n: 1, quality: request.quality, aspect_ratio: request.ratio, resolution: request.resolution,
        } : {}),
        size: sizeFromParams({ ...request, channel: "", count: 1 }),
        ...(references.length
          ? { image: references.length === 1 ? references[0] : references }
          : {}),
      };
  const response = await fetch(v1 + "/images/generations", {
    method: "POST",
    headers: bearerHeaders(auth.apiKey, { "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  const data = asRecord(await response.json().catch(() => null));
  const fail = () =>
    failure(
      data,
      response.status,
      model,
      response.headers.get("x-oneapi-request-id") || response.headers.get("x-request-id"),
    );
  const nested = asRecord(data?.data);
  if (!response.ok || data?.error || nested?.error || data?.success === false || extractJobStatus(data) === "failed")
    throw fail();
  const images = extractImages(data, origin);
  if (images.length) return { images };
  const state = extractJobStatus(data);
  if (state === "completed") throw fail();
  const taskId =
    (mj && mjTask(data)) ||
    textOf(data?.task_id) ||
    textOf(data?.taskId) ||
    textOf(nested?.task_id) ||
    textOf(nested?.taskId) ||
    ((state === "queued" || state === "processing") && textOf(data?.id));
  if (!taskId) throw fail();
  return { images: [], taskId };
}
