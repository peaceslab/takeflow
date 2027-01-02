import {
  bearerHeaders,
  errorMessage,
  normalizeJobStatus,
  splitOpenAIBase,
} from "@/lib/upstream";
import { ProviderError, type VideoProvider } from "./types";
import { asRecord, textOf, asList, downloadAsDataUrl } from "./media-utils";

const origins = [
  "https://openrouter.ai",
  "https://us.openrouter.ai",
  "https://eu.openrouter.ai",
];
export function isRouterVideoBase(base: string) {
  return origins.some((origin) => base === origin + "/api/v1");
}
function pollingUrl(raw: string, base: string) {
  const url = new URL(raw, base);
  if (
    !origins.includes(url.origin) ||
    url.username ||
    url.password ||
    !/^\/api\/v1\/videos\/[\w.-]+$/.test(url.pathname)
  )
    throw new ProviderError("OpenRouter 返回的轮询地址无效", 502);
  return url.href;
}
function reference(kind: string, url: string) {
  const type = kind + "_url";
  return { type, [type]: { url } };
}
export const routerVideo: VideoProvider<"openrouter-video"> = {
  id: "openrouter-video",
  capability: "video",
  async create(auth, r) {
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    const frames = r.mode === "image-to-video";
    const input_references = [
      ...(frames ? [] : r.images.map((url) => reference("image", url))),
      ...(r.videos ?? []).map((url) => reference("video", url)),
      ...(r.audios ?? []).map((url) => reference("audio", url)),
    ];
    const response = await fetch(v1 + "/videos", {
      method: "POST",
      headers: bearerHeaders(auth.apiKey, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({
        model: r.model,
        prompt: r.prompt,
        duration: r.duration,
        resolution: r.resolution,
        aspect_ratio: r.ratio,
        generate_audio: r.hasSound,
        ...(frames
          ? {
              frame_images: r.images.map((url, i) => ({
                ...reference("image", url),
                frame_type: i ? "last_frame" : "first_frame",
              })),
            }
          : {}),
        ...(input_references.length ? { input_references } : {}),
        ...(r.videos?.length ? { task: "generate" } : {}),
      }),
    });
    const data = asRecord(await response.json().catch(() => null));
    const id = textOf(data?.id);
    if (data?.error || normalizeJobStatus(data?.status) === "failed") {
      throw new ProviderError(errorMessage(data, 502), response.ok ? 502 : response.status);
    }
    if (!response.ok || !id)
      throw new ProviderError(
        response.ok
          ? "OpenRouter 未返回任务 ID"
          : errorMessage(data, response.status),
        response.ok ? 502 : response.status,
      );
    const raw = textOf(data?.polling_url);
    return { taskId: raw && isRouterVideoBase(v1) ? pollingUrl(raw, v1) : id };
  },
  async query(auth, taskId) {
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    const base =
      taskId.startsWith("https://") && isRouterVideoBase(v1)
        ? pollingUrl(taskId, v1)
        : v1 + "/videos/" + encodeURIComponent(taskId);
    const response = await fetch(base, {
      headers: bearerHeaders(auth.apiKey),
      cache: "no-store",
      redirect: "error",
    });
    const data = asRecord(await response.json().catch(() => null));
    if (!response.ok || !data)
      throw new ProviderError(
        errorMessage(data, response.status),
        response.ok ? 502 : response.status,
      );
    const status = normalizeJobStatus(data.status);
    if (!status || status === "failed" || data.error)
      return { status: "failed", error: errorMessage(data, 502) };
    if (status !== "completed")
      return {
        status,
        progress:
          typeof data.progress === "number" ? data.progress + "%" : undefined,
      };
    const videos = asList(data.urls)
      .map(textOf)
      .filter((url) => url.startsWith("https://"));
    if (!videos.length)
      videos.push(
        await downloadAsDataUrl(
          base.split("?")[0] + "/content",
          bearerHeaders(auth.apiKey),
        ),
      );
    return { status, videos };
  },
};
