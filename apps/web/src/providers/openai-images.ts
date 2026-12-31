import {
  isMjImagine, fixedSeedreamTier,
  genericImageAttempts,
  gptImageAttempts,
  isGeminiImageModel,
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
import { generateCatalogImage,mjProxy } from "./imagine";
import { ProviderError, type ImageProvider, type ImageRequest } from "./types";

function looksLikePanic(data: unknown) {
  return /panic/i.test(JSON.stringify(data ?? ""));
}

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
  form.set("aspect_ratio", request.ratio);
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

function isPublicHttpUrl(url: string) {
  return /^https?:\/\//i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(url);
}

/** 中转拒收内联图时，把本地参考图转成 data URL 再试一次，不把文件发到第三方临时盘。 */
async function inlineReference(source: string) {
  if (source.startsWith("data:") || isPublicHttpUrl(source)) return source;
  const { mimeType, base64 } = await readMedia(source);
  return `data:${mimeType};base64,${base64}`;
}

function rejectsInlineReference(message: string) {
  return /base64/i.test(message);
}

/** Token75 这类中转的 /images/generations 会直接 404，GPT 生图要从对话接口取回图片。 */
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

function explainImageError(message: string) {
  const channel = message.match(/No available channel for model (.+?) under group (.+?) \(distributor\)/i);
  if (channel) return `当前密钥分组 ${channel[2]} 没有模型 ${channel[1]} 的可用渠道`;
  const grouped = message.match(/分组 (.+?) 下模型 (.+?) 无可用渠道/);
  if (grouped) return `当前密钥分组 ${grouped[1]} 没有模型 ${grouped[2]} 的可用渠道`;
  return message;
}

/** 部分中转把 Gemini 生图包在 chat/completions 里，字段名不统一，全部带上。 */
async function postGeminiChat(v1: string, apiKey: string, request: ImageRequest, size: string) {
  const imageSize = request.resolution;
  const aspectRatio = request.ratio;
  const imageConfig = { imageSize, aspectRatio };
  const image_config = { image_size: imageSize, aspect_ratio: aspectRatio };
  const content = request.references.length
    ? [
        { type: "text", text: request.prompt },
        ...request.references.map((url) => ({ type: "image_url", image_url: { url } })),
      ]
    : request.prompt;
  return fetch(`${v1}/chat/completions`, {
    method: "POST",
    headers: bearerHeaders(apiKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      model: request.model,
      messages: [{ role: "user", content }],
      stream: false,
      modalities: ["text", "image"],
      size,
      image_size: imageSize,
      aspect_ratio: aspectRatio,
      imageConfig,
      image_config,
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig, image_config, image_size: imageSize },
      extra_body: {
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig, image_config },
        google: { imageConfig, image_config },
        image_size: imageSize,
        imageConfig,
        image_config,
      },
    }),
  });
}

type Attempt = { body: Record<string, unknown>; asyncMode: boolean };

function generationAttempts(request: ImageRequest, prompt: string, size: string): Attempt[] {
  const base = { model: request.model, prompt, n: 1, size, ratio: request.ratio, resolution: request.resolution };
  if (isGptImageModel(request.model)) return gptImageAttempts({ ...base, quality: request.quality });
  return genericImageAttempts(base);
}

export const openaiImages: ImageProvider<"openai-images"> = {
  id: "openai-images",
  capability: "image",

  async generate(auth, request) {
    if (isMjImagine(request.model) || fixedSeedreamTier(request.model)) return generateCatalogImage(auth, request);
    const { origin, v1 } = splitOpenAIBase(auth.baseUrl);
    const size = sizeFromParams({ ...request, channel: "", count: 1 });
    const prompt =
      request.ratio === "1:1"
        ? request.prompt
        : `${request.prompt}\n\n画面按 ${request.ratio} 构图，主体放在安全区内，不要生成正方形。`;
    const refs = referenceFields(request.references);

    let response: Response | null = null;
    let data: unknown = null;
    let images: string[] = [];
    let taskId: string | undefined;
    const send = async (payload: Record<string, unknown>, asyncMode: boolean) => {
      response = await postGenerations(v1, auth.apiKey, payload, asyncMode);
      data = await response.json().catch(() => null);
      images = extractImages(data, origin);
      taskId = extractTaskId(data);
    };

    if (isGeminiImageModel(request.model)) {
      const failures: string[] = [];
      response = await postGeminiNative(origin, auth.apiKey, request);
      data = await response.json().catch(() => null);
      images = extractImages(data, origin);
      if (!response.ok || !images.length) {
        const nativeError = geminiFailure(data, response.status);
        if (nativeError) failures.push(nativeError);
        response = await postGeminiChat(v1, auth.apiKey, request, size);
        data = await response.json().catch(() => null);
        images = extractImages(data, origin);
        taskId = extractTaskId(data);
        if (!response.ok || (!images.length && !taskId)) {
          const chatError = geminiFailure(data, response.status);
          if (chatError) failures.push(chatError);
        }
      }
      if (!images.length && !taskId) {
        throw new ProviderError(explainImageError(failures.find(Boolean) || "渠道没有返回图片"), response?.status || 502);
      }
    } else {
      if (isGptImageModel(request.model) && request.references.length) {
        response = await postImageEdits(v1, auth.apiKey, request, prompt, size);
        data = await response.json().catch(() => null);
        images = extractImages(data, origin);
        taskId = extractTaskId(data);
      }
      if (!images.length && !taskId) {
        for (const attempt of generationAttempts(request, prompt, size)) {
          await send({ ...attempt.body, ...refs }, attempt.asyncMode);
          const res = response as Response | null;
          if (res?.ok && (images.length || taskId) && !looksLikePanic(data)) break;
          if (!res?.ok && !looksLikePanic(data)) break;
        }
      }
      if (!images.length && !taskId) {
        response = await postImageChat(v1, auth.apiKey, request, prompt, size);
        data = await response.json().catch(() => null);
        images = extractImages(data, origin);
        taskId = extractTaskId(data);
        if (
          request.references.length &&
          !images.length &&
          !taskId &&
          rejectsInlineReference(errorMessage(data, response.status))
        ) {
          const published = await Promise.all(request.references.map(inlineReference));
          response = await postImageChat(v1, auth.apiKey, { ...request, references: published }, prompt, size);
          data = await response.json().catch(() => null);
          images = extractImages(data, origin);
          taskId = extractTaskId(data);
        }
      }
    }

    const res = response as Response | null;
    if (!res || (!res.ok && !images.length && !taskId)) {
      throw new ProviderError(explainImageError(errorMessage(data, res?.status || 502)), res?.status || 502);
    }
    if (!images.length && !taskId) {
      const message = errorMessage(data, res.status);
      throw new ProviderError(
        message !== `渠道返回 ${res.status}` ? message : "渠道没有返回图片或任务 ID，这个模型可能未开通生图",
      );
    }
    return { images, taskId: images.length ? undefined : taskId };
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
    if (status === "failed") return { status, error: errorMessage(data, 200) };
    return { status: images.length ? "completed" : status, images };
  },
};
