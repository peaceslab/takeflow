import type { Node } from "@xyflow/react";
import { parseMediaObjects } from "@canvas/lib/result-parser";

export type OutputCheck = { ok: boolean; message: string };
function probe(
  url: string,
  kind: "img" | "video" | "audio",
  signal: AbortSignal,
): Promise<OutputCheck> {
  return new Promise((resolve) => {
    const media = document.createElement(kind);
    const aborted = () => finish(false, "已停止检查");
    const timeout = setTimeout(
      () => finish(false, "读取超时，建议先检查网络"),
      12000,
    );
    function finish(ok: boolean, message: string) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", aborted);
      media.onerror = media.onload = media.onloadedmetadata = null;
      media.removeAttribute("src");
      if (media instanceof HTMLMediaElement) media.load();
      resolve({ ok, message });
    }
    if (signal.aborted) return aborted();
    signal.addEventListener("abort", aborted, { once: true });
    media.onerror = () => finish(false, "无法读取媒体，建议先检查链接");
    if (media instanceof HTMLImageElement) {
      media.onload = () =>
        media.naturalWidth && media.naturalHeight
          ? finish(true, `${media.naturalWidth} × ${media.naturalHeight}`)
          : finish(false, "图片尺寸无效");
    } else {
      media.preload = "metadata";
      media.onloadedmetadata = () => {
        if (!Number.isFinite(media.duration) || media.duration <= 0)
          return finish(false, "时长无效");
        if (
          media instanceof HTMLVideoElement &&
          !(media.videoWidth && media.videoHeight)
        )
          return finish(false, "视频尺寸无效");
        finish(true, `${media.duration.toFixed(1)} 秒`);
      };
    }
    media.src = url;
  });
}

export async function checkAgentOutput(
  node: Node,
  signal: AbortSignal,
): Promise<OutputCheck> {
  const result =
    typeof node.data.result === "string" ? node.data.result.trim() : "";
  if (node.data.status === "failed") return { ok: false, message: "生成失败" };
  if (!result) return { ok: false, message: "没有输出" };
  if (node.type === "textNode")
    return { ok: true, message: `${result.length} 字符` };
  const items = parseMediaObjects(result);
  if (!items.length) return { ok: false, message: "没有媒体" };
  const kind =
    node.type === "videoNode"
      ? "video"
      : node.type === "audioNode"
        ? "audio"
        : "img";
  let last: OutputCheck = { ok: false, message: "无法检查" };
  for (const { url } of items) {
    if (
      typeof url !== "string" ||
      !/^(https?:\/\/|blob:|data:|\/[^/])/i.test(url)
    )
      return { ok: false, message: "无效的媒体地址" };
    last = await probe(url, kind, signal);
    if (!last.ok) return last;
  }
  return items.length === 1
    ? last
    : { ok: true, message: `${items.length} 项可读取` };
}
