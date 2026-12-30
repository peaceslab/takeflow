import type { AttachmentKind, CreateMode, MessageAttachment } from "./types";

export type { AttachmentKind, MessageAttachment };

const IMAGE_MAX = 20 * 1024 * 1024;
const VIDEO_MAX = 80 * 1024 * 1024;
const AUDIO_MAX = 40 * 1024 * 1024;
const DOC_MAX = 20 * 1024 * 1024;

const IMAGE_EXTS = /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i;
const VIDEO_EXTS = /\.(mp4|webm|mov|mkv|avi)$/i;
const AUDIO_EXTS = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;
const DOC_EXTS = /\.(pdf|txt|md|markdown|docx?|csv|json|pptx?|xlsx?|rtf)$/i;

const KIND_LABEL: Record<AttachmentKind, string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
  document: "文档",
};

export function attachmentKindFromFile(file: File): AttachmentKind | null {
  if (file.type.startsWith("image/") || IMAGE_EXTS.test(file.name)) return "image";
  if (file.type.startsWith("video/") || VIDEO_EXTS.test(file.name)) return "video";
  if (file.type.startsWith("audio/") || AUDIO_EXTS.test(file.name)) return "audio";
  if (
    file.type.startsWith("text/") ||
    file.type === "application/pdf" ||
    file.type === "application/json" ||
    DOC_EXTS.test(file.name)
  ) {
    return "document";
  }
  return null;
}

export function allowedAttachmentKinds(mode: CreateMode): AttachmentKind[] {
  if (mode === "image" || mode === "video") return ["image"];
  if (mode === "music" || mode === "audio") return ["audio"];
  if (mode === "agent") return ["image", "video", "audio", "document"];
  return ["image", "video", "audio"];
}

export function attachmentAccept(mode: CreateMode) {
  const kinds = allowedAttachmentKinds(mode);
  const parts: string[] = [];
  if (kinds.includes("image")) parts.push("image/*");
  if (kinds.includes("video")) parts.push("video/*");
  if (kinds.includes("audio")) parts.push("audio/*");
  if (kinds.includes("document")) {
    parts.push(".pdf,.txt,.md,.doc,.docx,.csv,.json,.ppt,.pptx,.xls,.xlsx,.rtf,text/plain,application/pdf");
  }
  return parts.join(",");
}

export function attachmentLimit(mode: CreateMode) {
  if (mode === "image") return 4;
  if (mode === "video") return 4;
  return 6;
}

export function maxBytesForKind(kind: AttachmentKind) {
  if (kind === "video") return VIDEO_MAX;
  if (kind === "audio") return AUDIO_MAX;
  if (kind === "document") return DOC_MAX;
  return IMAGE_MAX;
}

export function attachmentKindLabel(kind: AttachmentKind) {
  return KIND_LABEL[kind];
}

export function mentionLabelFor(items: MessageAttachment[], id: string) {
  const item = items.find((entry) => entry.id === id);
  if (!item) return "";
  const index = items.filter((entry) => entry.kind === item.kind).findIndex((entry) => entry.id === id);
  if (index < 0) return "";
  return `${KIND_LABEL[item.kind]}${index + 1}`;
}

function documentExcerpt(item: MessageAttachment) {
  if (item.kind !== "document") return "";
  const textual =
    item.mime.startsWith("text/") ||
    /json|markdown|csv/.test(item.mime) ||
    /\.(txt|md|markdown|csv|json)$/i.test(item.name);
  if (!textual || !item.dataUrl.startsWith("data:")) return "";
  const comma = item.dataUrl.indexOf(",");
  if (comma < 0) return "";
  try {
    const raw = item.dataUrl.slice(comma + 1);
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const text = new TextDecoder().decode(bytes).trim();
    if (!text) return "";
    return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
  } catch {
    return "";
  }
}

export function formatAttachmentLegend(items: MessageAttachment[]) {
  if (!items.length) return "";
  const counts: Partial<Record<AttachmentKind, number>> = {};
  const lines = items.map((item) => {
    const index = (counts[item.kind] || 0) + 1;
    counts[item.kind] = index;
    const label = `@${KIND_LABEL[item.kind]}${index}（${item.name}）`;
    const excerpt = documentExcerpt(item);
    return excerpt ? `${label}\n${excerpt}` : label;
  });
  return `附件：\n${lines.join("\n")}`;
}

export function defaultPromptForAttachments(mode: CreateMode) {
  if (mode === "image") return "根据参考图生成";
  if (mode === "video") return "根据参考素材生成视频";
  if (mode === "agent") return "请查看这些附件并给出说明";
  return "请参考这些附件";
}

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

export async function filesToAttachments(
  files: File[],
  mode: CreateMode,
  existing: MessageAttachment[],
): Promise<{ items: MessageAttachment[]; error?: string }> {
  const allowed = allowedAttachmentKinds(mode);
  const limit = attachmentLimit(mode);
  const next = [...existing];
  let error: string | undefined;

  for (const file of files) {
    if (next.length >= limit) {
      error = `最多添加 ${limit} 个附件`;
      break;
    }
    const kind = attachmentKindFromFile(file);
    if (!kind || !allowed.includes(kind)) {
      error =
        mode === "image"
          ? "图片生成只支持上传参考图"
          : `不支持该文件类型：${file.name}`;
      continue;
    }
    if (file.size > maxBytesForKind(kind)) {
      const mb = Math.round(maxBytesForKind(kind) / 1024 / 1024);
      error = `${file.name} 超过 ${mb}MB 限制`;
      continue;
    }
    const dataUrl = await readAsDataUrl(file);
    if (!dataUrl) {
      error = `${file.name} 读取失败`;
      continue;
    }
    next.push({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      kind,
      name: file.name,
      mime:
        file.type ||
        (kind === "image"
          ? "image/png"
          : kind === "video"
            ? "video/mp4"
            : kind === "audio"
              ? "audio/mpeg"
              : "application/octet-stream"),
      dataUrl,
    });
  }

  return { items: next, error };
}

export function dataUrlToFile(item: MessageAttachment) {
  const comma = item.dataUrl.indexOf(",");
  const base64 = comma >= 0 ? item.dataUrl.slice(comma + 1) : item.dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], item.name, { type: item.mime });
}

export function hasChatPayload(content: unknown) {
  if (typeof content === "string") return Boolean(content.trim());
  return Array.isArray(content) && content.length > 0;
}

export function isInlineImageUrl(url?: string) {
  return Boolean(url?.startsWith("data:image/"));
}

export function attachmentPreviewSrc(item: MessageAttachment) {
  if (isInlineImageUrl(item.dataUrl) || item.dataUrl.startsWith("data:")) return item.dataUrl;
  if (item.remoteUrl && /^https?:\/\//i.test(item.remoteUrl)) return item.remoteUrl;
  return item.dataUrl || item.remoteUrl || "";
}

function escapeHtmlAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 悬浮 @ 参考标签时的大图预览：只有图片、视频有，返回 HTML 片段。 */
export function mentionPreviewHtml(item: MessageAttachment): string | null {
  const url = item.dataUrl || item.remoteUrl || "";
  if (!url || (item.kind !== "image" && item.kind !== "video")) return null;
  const style = "display:block;width:auto;height:auto;max-width:280px;max-height:280px;border-radius:6px";
  if (item.kind === "video") {
    return `<video src="${escapeHtmlAttribute(url)}" muted playsinline preload="metadata" style="${style}"></video>`;
  }
  return `<img src="${escapeHtmlAttribute(url)}" alt="" style="${style}" />`;
}

/** GPT 等对话接口不能把 /api/imagegen/file/... 这种相对路径当 base64。 */
export function chatImageUrl(item: MessageAttachment, origin = "") {
  if (isInlineImageUrl(item.dataUrl) || item.dataUrl.startsWith("data:image/")) {
    return item.dataUrl;
  }
  if (item.dataUrl.startsWith("data:")) return item.dataUrl;

  const remote = item.remoteUrl?.trim() || "";
  if (isInlineImageUrl(remote) || remote.startsWith("data:")) return remote;
  if (/^https?:\/\//i.test(remote)) return remote;
  if (remote.startsWith("/") && item.dataUrl) return item.dataUrl;
  if (remote.startsWith("/")) {
    return `${origin.replace(/\/$/, "")}${remote}`;
  }
  return item.dataUrl || "";
}

export function normalizeChatImageUrl(url: string, origin = "") {
  const value = url.trim();
  if (!value) return "";
  if (value.startsWith("data:")) return value;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/")) return `${origin.replace(/\/$/, "")}${value}`;
  return value;
}
