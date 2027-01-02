import { bearerHeaders, errorMessage, normalizeJobStatus, splitOpenAIBase } from "@/lib/upstream";
import { asRecord, downloadAsDataUrl, readMediaBlob, textOf, videoPixels } from "./media-utils";
import { ProviderError, type VideoProvider } from "./types";

/** Sora 只接受固定尺寸；其他兼容实现按短边档位换算。 */
function videoSize(model: string, resolution: string, ratio: string) {
  const portrait = ratio === "9:16" || ratio === "3:4";
  if (/sora/i.test(model)) {
    const size = resolution === "1080p" ? [1792, 1024] : [1280, 720];
    return (portrait ? size.toReversed() : size).join("x");
  }
  const { width, height } = videoPixels(resolution, ratio);
  return `${width}x${height}`;
}

function resultUrl(record: Record<string, unknown>) {
  const content = asRecord(record.content);
  return (
    textOf(asRecord(record.metadata)?.video_url) ||
    textOf(asRecord(record.output)?.video_url) ||
    textOf(asRecord(record.result)?.video_url) ||
    textOf(record.video_url) ||
    textOf(record.result_url) ||
    textOf(record.url) ||
    textOf(content?.video_url) ||
    textOf(asRecord(record.output)?.url)
  );
}

/** OpenAI 视频接口（Sora 及兼容中转）：multipart 创建任务，完成后拉取 /content。 */
export const openaiVideo: VideoProvider<"openai-video"> = {
  id: "openai-video",
  capability: "video",

  async create(auth, request) {
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    if(request.images.length>1 || request.videos?.length || request.audios?.length)throw new ProviderError("通用 OpenAI 视频协议仅支持单张参考图，请检查模型协议",400);
    const form = new FormData();
    form.set("model", request.model);
    form.set("prompt", request.prompt);
    if (!request.omitDuration && request.duration) form.set("seconds", String(request.duration));
    form.set("size", videoSize(request.model, request.resolution, request.ratio));
    if (request.mode !== "text-to-video" && request.images[0]) {
      form.set("input_reference", await readMediaBlob(request.images[0]), "reference");
    }

    const response = await fetch(`${v1}/videos`, {
      method: "POST",
      headers: bearerHeaders(auth.apiKey),
      body: form,
    });
    const data = await response.json().catch(() => null);
    const record = asRecord(data?.data) ?? asRecord(data);
    if (data?.error || record?.error || normalizeJobStatus(record?.status) === "failed") {
      throw new ProviderError(errorMessage(data?.error ? data : record, response.status), response.ok ? 502 : response.status);
    }
    const taskId = textOf(record?.task_id) || textOf(record?.id);
    if (!response.ok || !taskId) {
      throw new ProviderError(
        response.ok ? "渠道没有返回任务 ID" : errorMessage(data, response.status),
        response.ok ? 502 : response.status,
      );
    }
    return { taskId };
  },

  async query(auth, taskId) {
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    const base = `${v1}/videos/${encodeURIComponent(taskId)}`;
    const response = await fetch(base, { headers: bearerHeaders(auth.apiKey), cache: "no-store" });
    const data = await response.json().catch(() => null);
    const record = asRecord(asRecord(data)?.data) ?? asRecord(data);
    if (!response.ok || !record) throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);

    const status = normalizeJobStatus(record.status) || "queued";
    const progress = typeof record.progress === "number" ? `${record.progress}%` : undefined;
    if (status === "failed" || data?.error || record.error) {
      return { status: "failed", error: errorMessage(data?.error ? data : record, 502) };
    }
    if (status !== "completed") return { status, progress };
    const url = resultUrl(record) || (await downloadAsDataUrl(`${base}/content`, bearerHeaders(auth.apiKey)));
    return { status, videos: [url] };
  },
};
