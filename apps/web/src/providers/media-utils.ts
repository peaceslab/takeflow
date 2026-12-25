import { ProviderError } from "./types";

const DATA_URL = /^data:([^;,]+)(;base64)?,([\s\S]*)$/;

export function textOf(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 去掉末尾斜杠和给定的版本后缀，得到接口根地址。 */
export function trimBase(baseUrl: string, suffix?: RegExp) {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  return suffix ? trimmed.replace(suffix, "") : trimmed;
}

export type InlineMedia = { mimeType: string; base64: string };

/** 参考图可能是 data URL 或 http(s) 地址；需要原始字节的上游统一转成 base64。 */
export async function readMedia(source: string): Promise<InlineMedia> {
  const match = DATA_URL.exec(source);
  if (match) {
    const [, mimeType, isBase64, payload] = match;
    const base64 = isBase64 ? payload : Buffer.from(decodeURIComponent(payload)).toString("base64");
    return { mimeType, base64 };
  }
  if (!/^https?:\/\//i.test(source)) throw new ProviderError("参考图地址无效", 400);
  const response = await fetch(source);
  if (!response.ok) throw new ProviderError(`读取参考图失败（${response.status}）`, 400);
  const mimeType = response.headers.get("content-type")?.split(";")[0] || "image/png";
  return { mimeType, base64: Buffer.from(await response.arrayBuffer()).toString("base64") };
}

export async function readMediaBlob(source: string) {
  const { mimeType, base64 } = await readMedia(source);
  return new Blob([Buffer.from(base64, "base64")], { type: mimeType });
}

/** 结果文件需要带密钥才能下载时，由服务端取回后转成 data URL 交给浏览器。 */
export async function downloadAsDataUrl(url: string, headers: HeadersInit, fallbackType = "video/mp4") {
  const response = await fetch(url, { headers, cache: "no-store" });
  if (!response.ok) throw new ProviderError(`下载生成结果失败（${response.status}）`, response.status);
  const mimeType = response.headers.get("content-type")?.split(";")[0] || fallbackType;
  const base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
  return `data:${mimeType};base64,${base64}`;
}

const K_TIER_SHORT_SIDE: Record<string, number> = { "1K": 1080, "2K": 1440, "4K": 2160 };

function videoShortSide(resolution: string) {
  const tier = K_TIER_SHORT_SIDE[resolution.trim().toUpperCase()];
  if (tier) return tier;
  const value = Number.parseInt(resolution, 10);
  return value >= 144 ? value : 720;
}

/** 视频按分辨率档位和宽高比换算像素，短边对齐档位。 */
export function videoPixels(resolution: string, ratio: string) {
  const short = videoShortSide(resolution);
  const [w, h] = ratio.split(":").map(Number);
  if (!w || !h || w === h) return { width: short, height: short };
  const long = Math.round((short * Math.max(w, h)) / Math.min(w, h) / 16) * 16;
  return w > h ? { width: long, height: short } : { width: short, height: long };
}
