import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";

import type { AppLocale } from "@canvas/i18n/routing";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * 格式化日期
 * @param iso ISO 日期字符串
 * @param formatStr 格式化字符串 (默认: yyyy/MM/dd HH:mm:ss)
 * @param locale 界面语言，传给 date-fns 的 locale
 * @returns 格式化后的日期字符串
 */
export function formatDate(
  iso: string,
  formatStr: string = "yyyy/MM/dd HH:mm:ss",
  locale: AppLocale = "zh",
): string {
  if (!iso) return "";
  try {
    void locale;
    return format(new Date(iso), formatStr, { locale: zhCN });
  } catch {
    return iso;
  }
}

/**
 * 格式化价格 (分转元)
 * - 如果是整数金额，不显示小数
 * - 如果有小数部分，保留 2 位小数
 * @param cents 价格（分）
 * @returns 格式化后的价格字符串 (例如: ¥29 或 ¥29.90)
 */
export function formatPrice(cents: number): string {
  const value = cents / 100;
  if (Number.isInteger(value)) {
    return `¥${value}`;
  }
  return `¥${value.toFixed(2)}`;
}

/**
 * 格式化积分展示 (积分分转积分)
 * @param creditCents 积分分 (100分 = 1积分)
 * @param precision 保留小数位数，默认 0 (例如: 100分 -> "1")
 * @returns 格式化后的积分字符串
 */
export function formatCredits(creditCents: number, precision: number = 0): string {
  // 由于后端已强制取整，这里直接显示整数积分即可
  // 如果需要显示小数（例如后台管理），可以手动传 precision > 0
  const credits = creditCents / 100;
  return credits.toFixed(precision);
}

/**
 * 从 URL 中提取文件扩展名
 * @param url 文件 URL
 * @param defaultExt 默认扩展名（如果无法从 URL 提取）
 * @returns 文件扩展名（不含点号）
 */
export function extractFileExtension(url: string, defaultExt = ""): string {
  if (!url) return defaultExt;

  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    // 匹配扩展名，支持更多格式
    const match = pathname.match(/\.([a-zA-Z0-9]+)(?:\?|$|#)/);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  } catch {
    // 如果 URL 解析失败，尝试用正则匹配
    const match = url.match(/\.([a-zA-Z0-9]+)(?:\?|$|#)/);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }

  return defaultExt;
}

/**
 * 从文件名中提取扩展名
 * @param fileName 文件名
 * @returns 文件扩展名（不含点号），如果找不到则返回空字符串
 */
export function extractExtensionFromFileName(fileName: string): string {
  if (!fileName) return "";
  const match = fileName.match(/\.([a-zA-Z0-9]+)$/);
  return match?.[1]?.toLowerCase() || "";
}

/**
 * 根据文件类型获取默认扩展名
 * @param type 文件类型
 * @returns 默认扩展名（不含点号）
 */
export function getDefaultExtension(type: "image" | "video" | "audio"): string {
  const extensions = {
    image: "jpg",
    video: "mp4",
    audio: "mp3",
  };
  return extensions[type] || "bin";
}

/**
 * 获取文件的扩展名（优先从多个来源提取）
 * @param url 文件 URL
 * @param fileName 文件名（可选）
 * @param fileType 文件类型（可选，用于后备）
 * @returns 文件扩展名（不含点号）
 */
export function getFileExtension(
  url?: string,
  fileName?: string,
  fileType?: "image" | "video" | "audio",
): string {
  // 1. 优先从文件名中提取
  if (fileName) {
    const ext = extractExtensionFromFileName(fileName);
    if (ext) return ext;
  }

  // 2. 从 URL 中提取
  if (url) {
    const ext = extractFileExtension(url);
    if (ext) return ext;
  }

  // 3. 根据文件类型使用默认扩展名
  if (fileType) {
    return getDefaultExtension(fileType);
  }

  // 4. 最后的后备方案
  return "bin";
}

/**
 * 触发浏览器下载文件
 * @param blob 文件 Blob
 * @param filename 文件名
 */
export function triggerDownload(blob: Blob, filename: string): void {
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = filename;
  // 使用 style 隐藏链接，避免影响页面布局
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // 延迟释放 URL，确保下载开始
  setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 100);
}

/**
 * 生成简短的文件名（不包含提示词）
 * @param type 文件类型
 * @param taskId 任务ID（可选）
 * @param index 索引（可选，从0开始）
 * @param timestamp 时间戳（可选，默认使用当前时间）
 * @returns 简短的文件名（不含扩展名）
 */
export function generateShortFileName(
  type: "image" | "video" | "audio",
  taskId?: string,
  index?: number,
  timestamp?: number,
): string {
  const typeMap = {
    image: "img",
    video: "vid",
    audio: "aud",
  };
  const typePrefix = typeMap[type];
  const ts = timestamp || Date.now();
  const dateStr = new Date(ts).toISOString().slice(0, 10).replace(/-/g, ""); // YYYYMMDD

  if (taskId) {
    // 使用任务ID的前8位 + 索引
    const taskIdShort = taskId.substring(0, 8);
    if (index !== undefined) {
      return `${typePrefix}_${taskIdShort}_${String(index + 1).padStart(
        3,
        "0",
      )}`;
    }
    return `${typePrefix}_${taskIdShort}`;
  }

  // 如果没有任务ID，使用日期 + 索引
  if (index !== undefined) {
    return `${typePrefix}_${dateStr}_${String(index + 1).padStart(3, "0")}`;
  }
  return `${typePrefix}_${dateStr}`;
}

/**
 * 格式化prompt，移除markdown格式以适配AI提供商
 * @param prompt 包含markdown格式的prompt文本
 * @returns 清理后的纯文本prompt
 */
/**
 * 真实字符数统计：按 Unicode 码点计数（Array.from），
 * 中文、emoji 等均按 1 个字符计，与后端 countBillableChars 口径一致。
 */
export function countRealChars(text: string): number {
  if (!text) return 0;
  return Array.from(text).length;
}

export function formatPromptForAI(prompt: string): string {
  if (!prompt || typeof prompt !== "string") {
    return prompt;
  }

  const original = prompt.replace(/\r\n/g, "\n").trim();
  if (!original) return "";

  const codeBlockRegex = /```[^\n]*\n?([\s\S]*?)```/g;

  const extractPromptFromJson = (text: string): string | null => {
    const trimmed = text.trim();
    if (
      !(
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"))
      )
    ) {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== "object") return null;
      const maybePrompt = (parsed as Record<string, unknown>).prompt;
      return typeof maybePrompt === "string" ? maybePrompt : null;
    } catch {
      return null;
    }
  };

  const codeBlocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = codeBlockRegex.exec(original)) !== null) {
    codeBlocks.push((match[1] || "").trim());
  }

  if (codeBlocks.length === 1) {
    const extracted = extractPromptFromJson(codeBlocks[0]);
    if (extracted) return formatPromptForAI(extracted);
  }

  const onlyCodeBlocks =
    original.replace(codeBlockRegex, "").trim().length === 0;
  let cleaned =
    onlyCodeBlocks && codeBlocks.length > 0
      ? codeBlocks.join("\n\n")
      : original;

  cleaned = cleaned.replace(codeBlockRegex, "$1");
  cleaned = cleaned.replace(/`([^`]+)`/g, "$1");
  cleaned = cleaned.replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1");
  cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  cleaned = cleaned.replace(/^#{1,6}\s+/gm, "");
  cleaned = cleaned.replace(/^[\s]*>\s+/gm, "");
  cleaned = cleaned.replace(/^[\s]*[-*+]\s+/gm, "");
  cleaned = cleaned.replace(/^[\s]*\d+\.\s+/gm, "");
  cleaned = cleaned.replace(/~~(.*?)~~/g, "$1");
  cleaned = cleaned.replace(/(\*\*|__)(.*?)\1/g, "$2");
  cleaned = cleaned.replace(/\*([^*\n]+)\*/g, "$1");
  cleaned = cleaned.replace(/^[\s]*[-*_]{3,}[\s]*$/gm, "");
  cleaned = cleaned.replace(/[\u200B-\u200D\uFEFF]/g, "");
  cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  return cleaned || original;
}
