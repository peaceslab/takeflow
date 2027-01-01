import { bearerHeaders, errorMessage, splitOpenAIBase } from "@/lib/upstream";
import { openaiVideo } from "./openai-video";
import { asRecord, textOf } from "./media-utils";
import { ProviderError, type VideoProvider } from "./types";

function ref(type: string, url: string, role = "reference") {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ProviderError(
      "Token75 需要可访问的参考素材地址，请使用 HTTPS 地址或配置对象存储",
      400,
    );
  }
  if (
    !["https:", "http:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(parsed.hostname)
  )
    throw new ProviderError(
      "Token75 无法读取本地参考素材，请使用公网链接或配置对象存储",
      400,
    );
  return { type, url, role };
}
// Token75 advertises aigas-video on /v1/videos. Preserve SKU spelling and reference roles.
export const token75Video: VideoProvider<"token75-video"> = {
  id: "token75-video",
  capability: "video",
  async create(auth, r) {
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    const references = [
      ...r.images.map((url, i) =>
        ref(
          "image",
          url,
          r.mode === "image-to-video"
            ? i
              ? "last_frame"
              : "first_frame"
            : "reference",
        ),
      ),
      ...(r.videos ?? []).map((url) => ref("video", url)),
      ...(r.audios ?? []).map((url) => ref("audio", url)),
    ];
    const shouldOmitDuration =
      r.omitDuration ||
      r.billing === "request" ||
      /-fixed(?=-|$)/i.test(r.model) ||
      /sd-2\.[56].*fixed/i.test(r.model);
    const payload: Record<string, unknown> = {
      model: r.model,
      prompt: r.prompt,
      resolution: r.resolution,
      aspect_ratio: r.ratio,
      ...(references.length ? { references } : {}),
    };
    if (
      !shouldOmitDuration &&
      typeof r.duration === "number" &&
      r.duration > 0
    ) {
      payload.duration = r.duration;
    }
    const response = await fetch(v1 + "/videos", {
      method: "POST",
      headers: bearerHeaders(auth.apiKey, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(payload),
    });
    const record = asRecord(await response.json().catch(() => null));
    const data = asRecord(record?.data) ?? record;
    const taskId = textOf(data?.task_id) || textOf(data?.id);
    if (!response.ok || !taskId)
      throw new ProviderError(
        response.ok
          ? "Token75 没有返回任务 ID"
          : errorMessage(record, response.status),
        response.ok ? 502 : response.status,
      );
    return { taskId };
  },
  query: openaiVideo.query,
};
