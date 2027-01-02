import {
  isMjImagine, fixedSeedreamTier,
  isGptImageModel,
  sizeFromParams,
} from "@/lib/image-models";
import {
  bearerHeaders,
  errorMessage,
  extractImages,
  extractJobStatus,
  extractTaskId,
  splitOpenAIBase,
} from "@/lib/upstream";
import { asList, asRecord, readMedia, readMediaBlob, textOf } from "./media-utils";
import { generateCatalogImage, isToken75GptImage, mjProxy } from "./imagine";
import { ProviderError, type ImageProvider, type ImageRequest } from "./types";

function referenceFields(references: string[]) {
  return {
    ...(references[0]
      ? { image: references[0], image_url: references[0], reference_image_url: references[0] }
      : {}),
    ...(references.length ? { images: references, reference_image_urls: references } : {}),
  };
}

async function postGenerations(v1: string, apiKey: string, payload: Record<string, unknown>, asyncMode: boolean) {
  return fetch(`${v1}/images/generations`, {
    method: "POST",
    headers: bearerHeaders(apiKey, {
      "Content-Type": "application/json",
      ...(asyncMode ? { "X-Async-Mode": "true" } : {}),
    }),
    body: JSON.stringify(payload),
  });
}

/** NewAPI 的 Gemini 生图只认原生 generateContent，打到 /images/generations 会返回 Invalid URL。 */
async function postGeminiNative(origin: string, apiKey: string, request: ImageRequest) {
  const references = await Promise.all(request.references.map(readMedia));
  return fetch(`${origin}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`, {
    method: "POST",
    headers: bearerHeaders(apiKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: request.prompt },
            ...references.map(({ mimeType, base64 }) => ({ inlineData: { mimeType, data: base64 } })),
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: request.ratio, imageSize: request.resolution },
      },
    }),
  });
}

function geminiFailure(data: unknown, status: number) {
  const message = errorMessage(data, status);
  if (message && !/invalid url/i.test(message) && message !== `渠道返回 ${status}`) return message;
  const record = asRecord(data);
  const blocked = textOf(asRecord(record?.promptFeedback)?.blockReason);
  if (blocked) return `请求被拦截：${blocked}`;
  for (const candidate of asList(record?.candidates)) {
    for (const part of asList(asRecord(asRecord(candidate)?.content)?.parts)) {
      const text = textOf(asRecord(part)?.text);
      if (text) return text;
    }
  }
  return "";
}

function referenceFileName(mimeType: string, index: number) {
  const ext = mimeType.includes("jpeg") || mimeType.includes("jpg")
    ? "jpg"
    : mimeType.includes("webp")
      ? "webp"
      : "png";
  return `reference-${index + 1}.${ext}`;
}

/** GPT 图生图走官方编辑接口，参考图用文件上传，避免中转拒绝 JSON 里的 base64。 */
async function postImageEdits(v1: string, apiKey: string, request: ImageRequest, prompt: string, size: string) {
  const form = new FormData();
  form.set("model", request.model);
  form.set("prompt", prompt);
  form.set("n", "1");
  form.set("size", size);
  form.set("quality", request.quality);
  const blobs = await Promise.all(request.references.map(readMediaBlob));
  const field = blobs.length > 1 ? "image[]" : "image";
  blobs.forEach((blob, index) => {
    form.append(field, blob, referenceFileName(blob.type, index));
  });
  return fetch(`${v1}/images/edits`, {
    method: "POST",
    headers: bearerHeaders(apiKey),
    body: form,
  });
}

/** 部分兼容渠道通过对话接口返回图片。 */
async function postImageChat(v1: string, apiKey: string, request: ImageRequest, prompt: string, size: string) {
  const content = request.references.length
    ? [
        { type: "text", text: prompt },
        ...request.references.map((url) => ({ type: "image_url", image_url: { url } })),
      ]
    : prompt;
  return fetch(`${v1}/chat/completions`, {
    method: "POST",
    headers: bearerHeaders(apiKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      model: request.model,
      messages: [{ role: "user", content }],
      stream: false,
      size,
      aspect_ratio: request.ratio,
    }),
  });
}

// A chat completion ID is a receipt, not a pollable image task.
export const chatImage: ImageProvider<"chat-image"> = {
  id: "chat-image",
  capability: "image",
  async generate(auth, request) {
    const { origin, v1 } = splitOpenAIBase(auth.baseUrl);
    const size = sizeFromParams({ ...request, channel: "", count: 1 });
    const prompt = request.ratio === "1:1" ? request.prompt : `${request.prompt}\n\n画面按 ${request.ratio} 构图。`;
    const response = await postImageChat(v1, auth.apiKey, request, prompt, size);
    const data = asRecord(await response.json().catch(() => null));
    const id = response.headers.get("x-oneapi-request-id") || response.headers.get("x-request-id");
    if (response.ok && !data?.error && extractJobStatus(data) !== "failed") {
      const images = extractImages(data, origin);
      if (images.length) return { images };
    }
    const detail = textOf(asRecord(data?.error)?.detail);
    const reason = response.ok && !data?.error && extractJobStatus(data) !== "failed"
      ? "对话接口未返回图片"
      : explainImageError(detail || errorMessage(data, response.status));
    throw new ProviderError(
      `${request.model} 对话生图失败（HTTP ${response.status}）${reason}${id ? " · 请求 ID " + id : ""}`,
      response.ok ? 502 : response.status,
    );
  },
};

function explainImageError(message: string) {
  const channel = message.match(/No available channel for model (.+?) under group (.+?) \(distributor\)/i);
  if (channel) return `当前密钥分组 ${channel[2]} 没有模型 ${channel[1]} 的可用渠道`;
  const grouped = message.match(/分组 (.+?) 下模型 (.+?) 无可用渠道/);
  if (grouped) return `当前密钥分组 ${grouped[1]} 没有模型 ${grouped[2]} 的可用渠道`;
  return message;
}

export const geminiRelayImage: ImageProvider<"gemini-relay-image"> = {
  id: "gemini-relay-image",
  capability: "image",
  async generate(auth, request) {
    const { origin } = splitOpenAIBase(auth.baseUrl);
    const response = await postGeminiNative(origin, auth.apiKey, request);
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error || extractJobStatus(data) === "failed") {
      throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
    }
    const images = extractImages(data, origin);
    if (!images.length) throw new ProviderError(geminiFailure(data, response.status) || "Gemini 中转没有返回图片");
    return { images };
  },
};

export const routerImage: ImageProvider<"openrouter-image"> = {
  id: "openrouter-image",
  capability: "image",
  async generate(auth, request) {
    const { origin, v1 } = splitOpenAIBase(auth.baseUrl);
    const response = await fetch(`${v1}/images`, {
      method: "POST",
      headers: bearerHeaders(auth.apiKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        model: request.model, prompt: request.prompt, aspect_ratio: request.ratio,
        resolution: request.resolution, quality: request.quality, n: 1,
        ...(request.references.length ? {
          input_references: request.references.map(url => ({ type: "image_url", image_url: { url } })),
        } : {}),
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error || extractJobStatus(data) === "failed") {
      throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
    }
    const images = extractImages(data, origin);
    if (!images.length) throw new ProviderError("OpenRouter 没有返回图片");
    return { images };
  },
};

function imageTaskId(data: unknown) {
  const row = asRecord(data);
  const nested = asRecord(row?.data) || asRecord(row?.task);
  for (const item of [nested, row]) {
    if (!item) continue;
    const { task_id, taskId, job_id, jobId } = item;
    const id = extractTaskId({ task_id, taskId, job_id, jobId });
    if (id) return id;
  }
  const state = extractJobStatus(data);
  if (state === "queued" || state === "processing") return extractTaskId({ id: nested?.id ?? row?.id });
}

export const openaiImages: ImageProvider<"openai-images"> = {
  id: "openai-images",
  capability: "image",

  async generate(auth, request) {
    if (isMjImagine(request.model) || fixedSeedreamTier(request.model) || isToken75GptImage(auth, request)) {
      return generateCatalogImage(auth, request);
    }
    const { origin, v1 } = splitOpenAIBase(auth.baseUrl);
    const gpt = isGptImageModel(request.model);
    const [w, h] = request.ratio.split(":").map(Number);
    const size = /^gpt-image-1(?:[.-]|$)/i.test(request.model)
      ? (w === h ? "1024x1024" : w > h ? "1536x1024" : "1024x1536")
      : sizeFromParams({ ...request, channel: "", count: 1 });
    let response: Response;
    if (gpt && request.references.length) {
      response = await postImageEdits(v1, auth.apiKey, request, request.prompt, size);
    } else {
      const base = { model: request.model, prompt: request.prompt, n: 1, size };
      const payload = gpt ? { ...base, quality: request.quality } : {
        ...base, aspect_ratio: request.ratio, resolution: request.resolution, ...referenceFields(request.references),
      };
      response = await postGenerations(v1, auth.apiKey, payload, !gpt);
    }
    const data = await response.json().catch(() => null);
    const state = extractJobStatus(data);
    if (!response.ok || data?.success === false || data?.error || data?.data?.error || state === "failed") {
      throw new ProviderError(explainImageError(errorMessage(data?.data?.error ? data.data : data, response.status)), response.ok ? 502 : response.status);
    }
    const images = extractImages(data, origin);
    if (images.length) return { images };
    const taskId = imageTaskId(data);
    if (taskId && state !== "completed") return { images, taskId };
    throw new ProviderError("渠道没有返回图片或可查询的任务 ID");
  },

  async query(auth, taskId) {
    if(taskId.startsWith("mj:"))return mjProxy.query!(auth,taskId);
    const { origin, v1 } = splitOpenAIBase(auth.baseUrl);
    const response = await fetch(`${v1}/images/generations/${encodeURIComponent(taskId)}`, {
      headers: bearerHeaders(auth.apiKey),
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new ProviderError(errorMessage(data, response.status), response.status);
    const images = extractImages(data, origin);
    const status = extractJobStatus(data) || (images.length ? "completed" : "processing");
    if (status === "failed" || data?.error) return { status: "failed", error: errorMessage(data, 200) };
    if (status === "completed" && !images.length) return { status: "failed", error: "任务已完成，但没有返回图片" };
    return { status: images.length ? "completed" : status, images };
  },
};
