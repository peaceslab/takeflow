import { arkRoot } from "@/lib/ark";
import { sizeFromRatio, sizeFromParams } from "@/lib/image-models";
import { manjuError, manjuPayload } from "@/lib/manju";
import { bearerHeaders, errorMessage, extractImages, normalizeJobStatus } from "@/lib/upstream";
import { asRecord, textOf } from "./media-utils";
import { ProviderError, type ImageProvider, type VideoProvider } from "./types";

const jsonHeaders = (apiKey: string) => bearerHeaders(apiKey, { "Content-Type": "application/json" });

/** Seedance 1.x 只认首帧 / 尾帧，2.x 起支持多张参考图。 */
function isSeedanceV1(model: string) {
  return /seedance-1/i.test(model);
}

function videoContent(
  model: string,
  prompt: string,
  images: string[],
  videos: string[],
  audios: string[],
  mode?: string,
) {
  const text = { type: "text", text: prompt };
  // 参考视频 / 参考音频走多模态参考通道，与参考图并列。
  const references = [
    ...videos.map((url) => ({
      type: "video_url",
      video_url: { url },
      role: "reference_video",
    })),
    ...audios.map((url) => ({
      type: "audio_url",
      audio_url: { url },
      role: "reference_audio",
    })),
  ];
  if (!images.length) return [text, ...references];
  const asFrames =
    isSeedanceV1(model) ||
    mode === "image-to-video" ||
    (!mode && images.length <= 2);
  const imageContent = asFrames
    ? images.slice(0, 2).map((url, index) => ({
        type: "image_url",
        image_url: { url },
        role: index === 0 ? "first_frame" : "last_frame",
      }))
    : images.map((url) => ({
        type: "image_url",
        image_url: { url },
        role: "reference_image",
      }));
  return [text, ...imageContent, ...references];
}

/** 火山方舟 Seedream：同步返回图片。 */
export const arkImage: ImageProvider<"ark-image"> = {
  id: "ark-image",
  capability: "image",

  async generate(auth, request) {
    const root = arkRoot(auth.baseUrl);
    const { references } = request;
    const response = await fetch(`${root}/images/generations`, {
      method: "POST",
      headers: jsonHeaders(auth.apiKey),
      body: JSON.stringify({
        model: request.model,
        prompt: request.prompt,
        size: /seedream[-_.]5[-.]5/i.test(request.model) ? sizeFromParams({...request,channel:"ark",count:1}) : sizeFromRatio(request.resolution, request.ratio),
        response_format: "url",
        watermark: false,
        ...(references.length ? { image: references.length === 1 ? references[0] : references } : {}),
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error) throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
    const images = extractImages(data, root);
    const rejected = Array.isArray(data?.data) && data.data.find((item: unknown) => asRecord(item)?.error);
    if (!images.length && rejected) throw new ProviderError(errorMessage(rejected, 502));
    if (!images.length) throw new ProviderError("渠道没有返回图片");
    return { images };
  },
};

/** 火山方舟 Seedance：创建任务后按 ID 查询。 */
export const arkVideo: VideoProvider<"ark-video"> = {
  id: "ark-video",
  capability: "video",

  async create(auth, request) {
    const response = await fetch(`${arkRoot(auth.baseUrl)}/contents/generations/tasks`, {
      method: "POST",
      headers: jsonHeaders(auth.apiKey),
      body: JSON.stringify({
        model: request.model,
        content: videoContent(
          request.model,
          request.prompt,
          request.images,
          request.videos ?? [],
          request.audios ?? [],
          request.mode,
        ),
        resolution: request.resolution.toLowerCase(),
        ratio: request.ratio,
        duration: request.omitDuration ? undefined : request.duration,
        ...(isSeedanceV1(request.model) ? { watermark: false } : { generate_audio: request.hasSound !== false }),
      }),
    });
    const data = await response.json().catch(() => null);
    const record = manjuPayload(data);
    if (record?.error || normalizeJobStatus(record?.status) === "failed") {
      throw new ProviderError(errorMessage(record, 502), response.ok ? 502 : response.status);
    }
    const taskId = textOf(record?.id);
    if (!response.ok || !taskId) {
      throw new ProviderError(
        response.ok ? "火山方舟没有返回任务 ID" : manjuError(data, response.status),
        response.ok ? 502 : response.status,
      );
    }
    return { taskId };
  },

  async query(auth, taskId) {
    const response = await fetch(
      `${arkRoot(auth.baseUrl)}/contents/generations/tasks/${encodeURIComponent(taskId)}`,
      { headers: jsonHeaders(auth.apiKey), cache: "no-store" },
    );
    const data = await response.json().catch(() => null);
    const record = manjuPayload(data);
    if (!response.ok || !record) {
      throw new ProviderError(manjuError(data, response.status), response.ok ? 502 : response.status);
    }
    const content = asRecord(record.content);
    const url = textOf(content?.video_url) || textOf(asRecord(content?.video_url)?.url);
    const status = normalizeJobStatus(record.status) || "queued";
    if (status === "failed" || record.error || (status === "completed" && !url)) {
      const detail = textOf(asRecord(record.error)?.message) || textOf(record.error) || textOf(record.message);
      const reason = record.status === "expired" ? "火山方舟视频任务已过期" : status === "completed" ? "火山方舟没有返回视频地址" : "视频生成失败";
      return { status: "failed", error: detail || reason };
    }
    if (status === "completed") return { status, videos: [url] };
    return { status };
  },
};
