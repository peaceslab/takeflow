/**
 * OSS 相关 API
 */

import { $post } from "./fetch";
import { browserFlowStore } from "../idb/browser-flow-store";
import { currentStorage, readableS3Url, s3UploadTicket } from "./storage-backend";
import { notice } from "@canvas/lib/i18n/notices";

/**
 * 获取上传地址（用于前端直传）。
 * 配了 S3 兼容后端时返回对象存储的预签名 PUT 地址，否则回落到本地文件路由。
 */
export async function getOssUploadUrl(
  fileName: string,
  contentType: string,
): Promise<{
  url: string;
  method: string;
  headers: Record<string, string>;
  filePath: string;
  publicUrl: string;
}> {
  const settings = await currentStorage();
  const ticket = await s3UploadTicket(fileName, contentType, settings);
  if (ticket && !settings.s3.publicBaseUrl) {
    ticket.publicUrl = await browserFlowStore.storePrivatePointer(fileName, contentType, ticket.publicUrl);
  }
  if (ticket) return ticket;
  return $post("/local-files/reserve", {
    fileName,
    contentType,
  });
}

/**
 * 上传文件到 OSS（使用预签名 URL）
 */
export async function uploadToOss(
  file: File,
  presignedUrl: string,
  headers: Record<string, string>,
): Promise<string> {
  const response = await fetch(presignedUrl, {
    method: "PUT",
    headers: {
      ...headers,
    },
    body: file,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      notice("uploadFailedDetail", {
        status: response.statusText,
        detail: errorText,
      }),
    );
  }

  // 返回文件的公开访问 URL（去掉查询参数）
  return presignedUrl.split("?")[0];
}

/**
 * 下载文件（通过后端代理，解决 CORS 问题）
 * 需要文件字节的场景使用，例如截帧、裁剪。把已有文件存到电脑走 createSignedDownloadGrant。
 */
export async function downloadFile(
  url: string,
  filename?: string,
): Promise<Blob> {
  void filename;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(notice("downloadFailed"));
  }
  return response.blob();
}

/** 本地版没有私有存储，地址本身就能访问；私有 S3 桶现签 GET。 */
export async function getOssSignedUrl(filePath: string): Promise<string> {
  return (await readableS3Url(filePath)) ?? filePath;
}

/**
 * 获取 OSS 文件的签名 URL（批量）
 * @param filePaths OSS 中的文件路径数组
 * @returns 签名 URL 数组（与输入顺序一致）
 */
export async function getOssSignedUrls(filePaths: string[]): Promise<string[]> {
  const promises = filePaths.map((filePath) => getOssSignedUrl(filePath));
  return Promise.all(promises);
}

/**
 * 智能获取 OSS URL（自动判断是否需要签名）
 * - 如果是完整 URL 且可以访问，直接返回
 * - 如果是 OSS 路径或无法访问，获取签名 URL
 * @param urlOrPath OSS URL 或路径
 * @returns 可访问的 URL
 */
export async function getOssAccessibleUrl(urlOrPath: string): Promise<string> {
  if (!urlOrPath) return urlOrPath;

  if (urlOrPath.startsWith("http://") || urlOrPath.startsWith("https://")) {
    try {
      const url = new URL(urlOrPath, window.location.href);
      if (url.origin === window.location.origin) {
        return urlOrPath;
      }
    } catch {}
  }

  return getOssSignedUrl(urlOrPath);
}

/** OSS Image Processing 源文件大小上限：20 MB */
const OSS_IP_MAX_BYTES = 20 * 1024 * 1024;

/**
 * 模块级文件大小缓存，key 为原始 URL，value 为字节数。
 * 优先由后台 assets.file_size 注入；不再默认打 OSS image/info。
 */
const ossSizeCache = new Map<string, number>();

function normalizeOssSizeCacheKey(url: string): string {
  if (!url) return url;
  try {
    const parsed = new URL(url, window.location.href);
    // 忽略签名与处理参数，同一对象不同 query 共用 size
    parsed.searchParams.delete("x-oss-process");
    parsed.searchParams.delete("Signature");
    parsed.searchParams.delete("OSSAccessKeyId");
    parsed.searchParams.delete("Expires");
    parsed.searchParams.delete("security-token");
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * 写入已知文件大小（通常来自 assets.file_size），供 resize 决策跳过 image/info。
 */
export function rememberOssImageFileSize(
  url: string,
  fileSizeBytes: number | null | undefined,
): void {
  if (!url) return;
  if (
    typeof fileSizeBytes !== "number" ||
    !Number.isFinite(fileSizeBytes) ||
    fileSizeBytes < 0
  ) {
    return;
  }
  ossSizeCache.set(normalizeOssSizeCacheKey(url), fileSizeBytes);
  ossSizeCache.set(url, fileSizeBytes);
}

/** 读取已缓存的文件大小（测试 / 调试） */
export function getRememberedOssImageFileSize(url: string): number | undefined {
  if (!url) return undefined;
  return ossSizeCache.get(url) ?? ossSizeCache.get(normalizeOssSizeCacheKey(url));
}

/** 测试用 */
export function clearRememberedOssImageFileSizes(): void {
  ossSizeCache.clear();
}

export function isOssImageOverProcessingLimit(fileSizeBytes: number): boolean {
  return fileSizeBytes > OSS_IP_MAX_BYTES;
}

/**
 * 获取 OSS 图片缩放 URL（同步）。
 *
 * - 已知 file_size（参数或缓存）且 >20MB：直接原图（OSS 在线处理上限）
 * - 已知 ≤20MB 或未知：乐观返回 resize URL；失败由调用方 onError 降级
 * - 默认不再请求 image/info（避免缩小时探测风暴）
 */
export function getOssImageResizeUrl(
  url: string,
  longEdge: number,
  sourceSize?: { width: number; height: number },
  fileSizeBytes?: number,
): string {
  if (!url) return url;
  if (url.includes("x-oss-process=")) return url;
  if (
    url.includes("Signature=") ||
    url.includes("OSSAccessKeyId=") ||
    url.includes("Expires=")
  ) {
    return url;
  }

  const normalizedLongEdge = Math.max(1, Math.round(longEdge));
  const shouldProcess = /aliyuncs\.com|oss-cn-|\.oss-/.test(url);
  if (!shouldProcess) return url;

  if (typeof fileSizeBytes === "number" && Number.isFinite(fileSizeBytes)) {
    rememberOssImageFileSize(url, fileSizeBytes);
  }

  const cachedSize =
    ossSizeCache.get(url) ?? ossSizeCache.get(normalizeOssSizeCacheKey(url));
  if (typeof cachedSize === "number" && cachedSize > OSS_IP_MAX_BYTES) {
    return url;
  }

  const useHeight =
    sourceSize &&
    Number.isFinite(sourceSize.width) &&
    Number.isFinite(sourceSize.height) &&
    sourceSize.height > sourceSize.width;
  const resizeParam = useHeight
    ? `image/resize,h_${normalizedLongEdge}`
    : `image/resize,w_${normalizedLongEdge}`;

  try {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.set("x-oss-process", resizeParam);
    return parsed.toString();
  } catch {
    const joiner = url.includes("?") ? "&" : "?";
    return `${url}${joiner}x-oss-process=${resizeParam}`;
  }
}

/**
 * 获取 OSS 视频截帧 URL（用于生成海报图）
 * @param url 原始视频 URL
 * @param width 目标宽度
 * @returns 截帧图片 URL
 */
export function getOssVideoPosterUrl(url: string, width: number): string {
  if (!url) return url;
  if (url.includes("x-oss-process=")) return url;
  if (
    url.includes("Signature=") ||
    url.includes("OSSAccessKeyId=") ||
    url.includes("Expires=")
  ) {
    return url;
  }

  const normalizedWidth = Math.max(1, Math.round(width));
  const shouldProcess = /aliyuncs\.com|oss-cn-|\.oss-/.test(url);
  if (!shouldProcess) return url;

  try {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.set(
      "x-oss-process",
      `video/snapshot,t_0,f_jpg,m_fast,w_${normalizedWidth}`,
    );
    return parsed.toString();
  } catch {
    const joiner = url.includes("?") ? "&" : "?";
    return `${url}${joiner}x-oss-process=video/snapshot,t_0,f_jpg,m_fast,w_${normalizedWidth}`;
  }
}

/**
 * 获取图片代理 URL（解决 CORS 问题，用于 Konva 等需要跨域加载图片的场景）
 * @param originalUrl 原始图片 URL
 * @returns 代理 URL
 */
export function getImageProxyUrl(originalUrl: string): string {
  if (!originalUrl) return originalUrl;

  // data / blob 无需代理（且代理无法正确处理）
  if (originalUrl.startsWith('data:') || originalUrl.startsWith('blob:')) {
    return originalUrl;
  }

  return originalUrl;
}

/**
 * 获取模型文件上传的预签名 URL（用于前端直传）
 */
export async function getOssModelUploadUrl(
  fileName: string,
  contentType: string,
): Promise<{
  url: string;
  method: string;
  headers: Record<string, string>;
  filePath: string;
  publicUrl: string;
}> {
  return getOssUploadUrl(fileName, contentType);
}

/**
 * 上传模型文件到 OSS（使用预签名 URL）
 */
export async function uploadModelToOss(
  file: File,
  presignedUrl: string,
  headers: Record<string, string>,
): Promise<string> {
  const response = await fetch(presignedUrl, {
    method: "PUT",
    headers: {
      ...headers,
    },
    body: file,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      notice("uploadFailedDetail", {
        status: response.statusText,
        detail: errorText,
      }),
    );
  }

  // 返回文件的公开访问 URL（去掉查询参数）
  return presignedUrl.split("?")[0];
}
