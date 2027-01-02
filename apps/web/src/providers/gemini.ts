import { errorMessage, normalizeJobStatus } from "@/lib/upstream";
import { asList, asRecord, downloadAsDataUrl, readMedia, textOf, trimBase } from "./media-utils";
import { ProviderError, type ImageProvider, type ProviderAuth, type VideoProvider } from "./types";

function geminiRoot(baseUrl: string) {
  return `${trimBase(baseUrl, /\/v1(beta)?$/)}/v1beta`;
}

const keyHeaders = (apiKey: string): HeadersInit => ({ "x-goog-api-key": apiKey.trim() });

async function call(auth: ProviderAuth, path: string, payload?: Record<string, unknown>) {
  const response = await fetch(`${geminiRoot(auth.baseUrl)}${path}`, {
    method: payload ? "POST" : "GET",
    headers: { ...keyHeaders(auth.apiKey), "Content-Type": "application/json" },
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });
  const raw: unknown = await response.json().catch(() => null);
  // Interactions 接口的错误体是单元素数组。
  const data = asRecord(Array.isArray(raw) ? raw[0] : raw);
  if (!response.ok || !data) throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
  return data;
}

/** Gemini 原生生图：generateContent 同步返回 inlineData。 */
export const geminiImage: ImageProvider<"gemini-image"> = {
  id: "gemini-image",
  capability: "image",

  async generate(auth, request) {
    const references = await Promise.all(request.references.map(readMedia));
    const data = await call(auth, `/models/${encodeURIComponent(request.model)}:generateContent`, {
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
    });
    const images: string[] = [];
    let text = "";
    for (const candidate of asList(data.candidates)) {
      for (const part of asList(asRecord(asRecord(candidate)?.content)?.parts)) {
        const inline = asRecord(asRecord(part)?.inlineData);
        const base64 = textOf(inline?.data);
        if (base64) images.push(`data:${textOf(inline?.mimeType) || "image/png"};base64,${base64}`);
        text ||= textOf(asRecord(part)?.text);
      }
    }
    if (!images.length) {
      const blocked = textOf(asRecord(data.promptFeedback)?.blockReason);
      throw new ProviderError(blocked ? `请求被拦截：${blocked}` : text || "渠道没有返回图片");
    }
    return { images };
  },
};

/** 在交互结果里找视频输出，兼容 inline data 和 uri 两种交付方式。 */
function findVideo(value: unknown): { data?: string; uri?: string; mimeType: string } | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVideo(item);
      if (found) return found;
    }
    return null;
  }
  const record = asRecord(value);
  if (!record) return null;
  if (record.type === "video" && (textOf(record.data) || textOf(record.uri))) {
    return { data: textOf(record.data), uri: textOf(record.uri), mimeType: textOf(record.mime_type) || "video/mp4" };
  }
  return findVideo(record.steps) || findVideo(record.content) || findVideo(record.outputs);
}

/** Gemini Omni 视频：Interactions API 后台运行，查询时视频以 base64 返回，转成 data URL 避免暴露密钥。 */
export const geminiVideo: VideoProvider<"gemini-video"> = {
  id: "gemini-video",
  capability: "video",

  async create(auth, request) {
    const images = await Promise.all(request.images.map(readMedia));
    const data = await call(auth, "/interactions", {
      model: request.model,
      input: images.length
        ? [
            { type: "text", text: request.prompt },
            ...images.map(({ mimeType, base64 }) => ({ type: "image", data: base64, mime_type: mimeType })),
          ]
        : request.prompt,
      response_format: {
        type: "video",
        duration: `${request.duration}s`,
        resolution: request.resolution.toLowerCase(),
        aspect_ratio: request.ratio,
      },
      background: true,
      store: true,
    });
    const taskId = textOf(data.id);
    if (!taskId) throw new ProviderError("渠道没有返回任务 ID");
    return { taskId };
  },

  async query(auth, taskId) {
    const data = await call(auth, `/interactions/${encodeURIComponent(taskId)}`);
    const status = normalizeJobStatus(data.status) || "processing";
    if (status === "failed") {
      return { status, error: textOf(asRecord(data.error)?.message) || "视频生成失败" };
    }
    if (status !== "completed") return { status };
    const video = findVideo(data);
    if (video?.data) return { status, videos: [`data:${video.mimeType};base64,${video.data}`] };
    if (video?.uri) return { status, videos: [await downloadAsDataUrl(video.uri, keyHeaders(auth.apiKey))] };
    return { status: "failed", error: "渠道没有返回视频" };
  },
};

export async function testGemini(auth: ProviderAuth) {
  await call(auth, "/models?pageSize=1");
}

export async function geminiSpeech({ auth, model, text, voice }: {
  auth: ProviderAuth; model: string; text: string; voice: string;
}) {
  const data = await call(auth, "/interactions", {
    model: model.replace(/^models\//, ""),
    input: [{ type: "user_input", content: [{ type: "text", text }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice: voice || "Kore" }] },
  });
  if (data.error || data.status === "failed") throw new ProviderError(errorMessage(data, 502));
  for (const step of asList(data.steps).slice().reverse()) {
    const row = asRecord(step);
    if (row?.type !== "model_output") continue;
    for (const part of asList(row.content)) {
      const audio = asRecord(part);
      if (audio?.type !== "audio" || !textOf(audio.data)) continue;
      const mime = textOf(audio.mime_type) || "audio/wav";
      if (!mime.startsWith("audio/")) continue;
      return `data:${mime};base64,${textOf(audio.data)}`;
    }
  }
  throw new ProviderError("Gemini 没有返回语音，请检查模型是否支持 Interactions 语音输出");
}
