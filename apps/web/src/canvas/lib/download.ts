/**
 * 下载工具函数
 * 提供统一的文件下载功能，支持单个和多个文件下载
 */

import { notice } from "@canvas/lib/i18n/notices";
import { toast } from "sonner";

/** 下载按钮最短 loading 时长，避免连点触发多次下载（与 useCommonNodeTools 一致） */
export const DOWNLOAD_LOADING_MIN_MS = 600;

let bulkDownloadInProgress = false;

/**
 * 常见的文件扩展名列表（用于验证）
 */
const VALID_EXTENSIONS = [
  // 图片
  "jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "ico",
  // 视频
  "mp4", "avi", "mov", "wmv", "flv", "webm", "mkv", "m4v",
  // 音频
  "mp3", "wav", "flac", "aac", "ogg", "m4a", "wma",
  // 其他
  "pdf", "zip", "rar", "7z", "txt", "json", "xml"
];

/**
 * 检查扩展名是否有效
 */
function isValidExtension(ext: string): boolean {
  return VALID_EXTENSIONS.includes(ext.toLowerCase());
}

/**
 * 从 URL 中提取文件名
 * @param url 文件 URL
 * @param defaultName 默认文件名（不含扩展名）
 * @param defaultExtension 默认扩展名
 * @returns 完整的文件名
 */
function extractFileName(
  url: string,
  defaultName?: string,
  defaultExtension?: string
): string {
  try {
    const urlObj = new URL(url, "http://localhost");
    const pathname = urlObj.pathname;
    const fileName = pathname.split("/").pop() || "";
    
    if (fileName) {
      // 移除查询参数
      const cleanFileName = fileName.split("?")[0];
      // 解码 URL 编码（例如 %3D -> =）
      let decodedFileName: string;
      try {
        decodedFileName = decodeURIComponent(cleanFileName);
      } catch {
        decodedFileName = cleanFileName;
      }
      
      // 尝试提取有效的扩展名
      const lastDotIndex = decodedFileName.lastIndexOf(".");
      if (lastDotIndex > 0 && lastDotIndex < decodedFileName.length - 1) {
        const fileExt = decodedFileName.substring(lastDotIndex + 1);
        // 检查扩展名是否有效（长度合理且是常见扩展名）
        if (fileExt.length <= 5 && isValidExtension(fileExt)) {
          // 扩展名有效，返回完整文件名
          return decodedFileName;
        }
        // 扩展名无效，可能是文件名的一部分（如 base64 编码）
        // 使用文件名部分 + 默认扩展名
        const nameWithoutExt = decodedFileName.substring(0, lastDotIndex);
        const defaultExt = defaultExtension || "png";
        return `${nameWithoutExt}.${defaultExt}`;
      }
      
      // 没有找到扩展名，使用默认扩展名
      const defaultExt = defaultExtension || "png";
      return `${decodedFileName}.${defaultExt}`;
    }
  } catch {
    // URL 解析失败，使用默认名称
  }

  // 使用默认名称
  const name = defaultName || `file_${Date.now()}`;
  const ext = defaultExtension || "png";
  return `${name}.${ext}`;
}

/** 与 downloadSingleFileDirect 一致：优先使用传入文件名，否则从 URL 解析 */
export function resolveDownloadFileName(url: string, filename?: string): string {
  return filename || extractFileName(url);
}

const DOWNLOAD_NODE_NAME_MAX = 60;

/** 去掉文件名里不能用的字符，过长时截断。 */
export function sanitizeDownloadNodeName(name: string | null | undefined): string {
  if (typeof name !== "string") return "";
  return name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, DOWNLOAD_NODE_NAME_MAX);
}

/** 在原文件名前拼接节点名称。名称为空时保持原文件名。 */
export function prefixDownloadFileName(
  nodeName: string | null | undefined,
  fileName: string,
): string {
  const safe = sanitizeDownloadNodeName(nodeName);
  if (!safe) return fileName;
  return `${safe}_${fileName}`;
}

function downloadFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot >= fileName.length - 1) return "";
  const ext = fileName.slice(dot + 1);
  if (ext.length <= 5 && isValidExtension(ext)) return ext;
  return "";
}

/**
 * 画布节点下载名：在文件夹内为「文件夹_画布_节点」，否则为「画布_节点」。
 * 扩展名沿用原文件，避免下载后打不开。
 */
export function buildCanvasNodeDownloadFileName(input: {
  folderName?: string | null;
  canvasName?: string | null;
  nodeName?: string | null;
  sourceFileName: string;
}): string {
  const parts = [
    sanitizeDownloadNodeName(input.folderName),
    sanitizeDownloadNodeName(input.canvasName),
    sanitizeDownloadNodeName(input.nodeName),
  ].filter((part) => part.length > 0);
  if (parts.length === 0) return input.sourceFileName;
  const ext = downloadFileExtension(input.sourceFileName);
  const base = parts.join("_");
  return ext ? `${base}.${ext}` : base;
}

export type DownloadFileItem = {
  url: string;
  filename?: string;
};

function clickDownload(href: string, fileName: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  link.style.position = "fixed";
  link.style.top = "-9999px";
  link.style.left = "-9999px";
  link.style.opacity = "0";
  link.style.pointerEvents = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
  }, 100);
}

const mediaExtensions: Record<string, string> = {
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
  "audio/vnd.wave": "wav", "audio/mpeg": "mp3", "audio/mp3": "mp3",
  "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac",
  "audio/ogg": "ogg", "audio/webm": "webm", "audio/flac": "flac",
  "audio/x-flac": "flac", "audio/opus": "opus",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
};

/** 本地资源地址可能只有 ID。用实际媒体类型修正默认的 PNG 后缀。 */
function mediaDownloadName(fileName: string, mime: string): string {
  const ext = mediaExtensions[mime.split(";")[0].trim().toLowerCase()];
  if (!ext || !/\.png$/i.test(fileName)) return fileName;
  return fileName.slice(0, -3) + ext;
}

/** 能读到字节就存成本地文件；跨域读不到时退回直接打开地址。 */
async function saveToDisk(url: string, fileName: string): Promise<string> {
  try {
    const response = await fetch(url);
    if (response.ok) {
      const blob = await response.blob();
      const name = mediaDownloadName(fileName, blob.type);
      const href = URL.createObjectURL(blob);
      clickDownload(href, name);
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
      return name;
    }
  } catch {
    // 跨域地址读不到字节，交给浏览器自己处理。
  }
  clickDownload(url, fileName);
  return fileName;
}

export async function saveFilesWithProxy(
  items: DownloadFileItem[],
): Promise<{ started: number; failed: number }> {
  let started = 0;
  let failed = 0;
  for (const item of items) {
    try {
      await saveToDisk(item.url, resolveDownloadFileName(item.url, item.filename));
      started += 1;
    } catch (error) {
      failed += 1;
      console.error("下载失败:", error);
    }
  }
  return { started, failed };
}

export async function downloadSingleFile(
  url: string,
  filename?: string,
  options?: { notify?: boolean },
): Promise<void> {
  try {
    const fileName = await saveToDisk(url, resolveDownloadFileName(url, filename));
    if (options?.notify !== false) {
      toast.success(notice("downloadStarted", { name: fileName }));
    }
  } catch (error) {
    console.error("下载失败:", error);
    toast.error(
      error instanceof Error ? error.message : notice("downloadFailed")
    );
    throw error;
  }
}

/**
 * 直接下载单个文件（不通过代理，适用于不需要 CORS 的场景）
 * @param url 文件 URL
 * @param filename 可选的文件名（如果不提供，会从 URL 中提取）
 * @returns void
 */
export function downloadSingleFileDirect(
  url: string,
  filename?: string,
  options?: { showToast?: boolean },
): void {
  try {
    const fileName = resolveDownloadFileName(url, filename);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    // 不设置 target，避免打开新标签页导致页面闪烁
    // 使用更好的方式隐藏元素，避免触发重排
    link.style.position = "fixed";
    link.style.top = "-9999px";
    link.style.left = "-9999px";
    link.style.opacity = "0";
    link.style.pointerEvents = "none";

    document.body.appendChild(link);
    link.click();
    // 延迟移除，确保下载开始
    setTimeout(() => {
      document.body.removeChild(link);
    }, 100);

    if (options?.showToast !== false) {
      toast.success(notice("downloadStarted", { name: fileName }));
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : notice("downloadFailedLater");
    toast.error(errorMessage);
    throw error;
  }
}

/**
 * 多个地址分别交给浏览器保存，不再收成 Blob 或打包。
 */
export async function downloadMultipleFiles(
  urls: string[],
  options?: {
    delay?: number;
    onProgress?: (current: number, total: number) => void;
  }
): Promise<void> {
  if (urls.length === 0) {
    toast.error(notice("downloadNone"));
    return;
  }

  if (urls.length === 1) {
    await downloadSingleFile(urls[0]);
    options?.onProgress?.(1, 1);
    return;
  }

  const toastId = "download-multiple";
  try {
    const { started, failed } = await saveFilesWithProxy(
      urls.map((url) => ({ url })),
    );
    options?.onProgress?.(started, urls.length);
    if (started === 0) {
      toast.error(notice("downloadFailed"), { id: toastId });
      return;
    }
    toast.success(notice("downloadStarting", { count: started }), { id: toastId });
    if (failed > 0) {
      toast.error(notice("downloadFailed"));
    }
  } catch (error) {
    console.error("下载失败:", error);
    toast.error(
      error instanceof Error ? error.message : notice("downloadFailed"),
      { id: toastId }
    );
    throw error;
  }
}

/**
 * 画布框选下载。多个文件逐个保存。
 */
export async function downloadMultipleFileItems(
  items: DownloadFileItem[],
  options?: {
    onProgress?: (current: number, total: number) => void;
  },
): Promise<void> {
  if (items.length === 0) {
    toast.error(notice("downloadNone"));
    return;
  }

  if (bulkDownloadInProgress) return;

  bulkDownloadInProgress = true;
  const startedAt = Date.now();

  try {
    const { started } = await saveFilesWithProxy(items);
    options?.onProgress?.(started, items.length);
    if (started === 0) throw new Error(notice("downloadFailed"));
    toast.success(notice("downloadStarting", { count: started }));
  } catch (error) {
    console.error("下载失败:", error);
    toast.error(
      error instanceof Error ? error.message : notice("downloadFailed"),
      { id: "download-multiple" },
    );
    throw error;
  } finally {
    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(0, DOWNLOAD_LOADING_MIN_MS - elapsed);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    bulkDownloadInProgress = false;
  }
}

/**
 * 直接下载多个文件（不通过代理，适用于不需要 CORS 的场景）
 * @param urls 文件 URL 数组
 * @param options 可选配置
 * @param options.delay 文件之间的下载延迟（毫秒），默认 300ms
 * @param options.onProgress 进度回调函数
 * @returns void
 */
export function downloadMultipleFilesDirect(
  urls: string[],
  options?: {
    delay?: number;
    onProgress?: (current: number, total: number) => void;
  }
): void {
  if (urls.length === 0) {
    toast.error(notice("downloadNone"));
    return;
  }

  const delay = options?.delay || 300;

  try {
    if (urls.length === 1) {
      // 只有一张图片，使用单文件下载
      downloadSingleFileDirect(urls[0]);
      return;
    }

    // 多张图片，依次下载
    urls.forEach((url, index) => {
      setTimeout(() => {
        const fileName = extractFileName(url, undefined, `file_${index + 1}.png`);
        downloadSingleFileDirect(url, fileName);
        
        // 更新进度
        options?.onProgress?.(index + 1, urls.length);
      }, index * delay);
    });

    toast.success(notice("downloadStarting", { count: urls.length }));
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : notice("downloadFailedLater");
    toast.error(errorMessage);
    throw error;
  }
}

