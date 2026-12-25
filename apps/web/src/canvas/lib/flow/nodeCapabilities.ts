"use client";

import type { Node } from "@xyflow/react";
import { getNodeTypeDefaultName, NODE_TYPES, type NodeType } from "@canvas/lib/flow/constants";
import { parseMediaObjects } from "@canvas/lib/result-parser";

function extensionFromMediaUrl(url: string): string {
  const withoutQuery = url.split("?")[0] ?? url;
  const lastSegment = withoutQuery.split("/").pop() ?? "";
  const dot = lastSegment.lastIndexOf(".");
  if (dot === -1) return "";
  return lastSegment.slice(dot + 1).toLowerCase();
}

function kindFromMimeOrTypeString(s: string): "image" | "video" | "audio" | null {
  const t = s.trim().toLowerCase();
  if (t.startsWith("image/")) return "image";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  if (t === "image" || t === "video" || t === "audio") return t;
  return null;
}

export function getUploadMediaKindFromMimeType(
  mimeType: string,
): "image" | "video" | "audio" | null {
  return kindFromMimeOrTypeString(mimeType);
}

export function getUploadMediaRemovalUpdates() {
  return {
    result: undefined,
    status: "idle",
    error: undefined,
    uploadedFileType: undefined,
    lastResizedImageUrl: undefined,
    lastResizedVideoUrl: undefined,
  } as const;
}

export function getUploadMediaPendingUpdates(
  uploadedFileType: "image" | "video" | "audio",
) {
  return {
    ...getUploadMediaRemovalUpdates(),
    status: "pending",
    uploadedFileType,
  } as const;
}

/** 首条媒体 JSON 对象上的 mime / mimeType / type 等字段 */
function kindFromFirstMediaMetadata(obj: Record<string, unknown>): "image" | "video" | "audio" | null {
  for (const key of ["mime", "mimeType", "type"] as const) {
    const v = obj[key];
    if (typeof v === "string") {
      const k = kindFromMimeOrTypeString(v);
      if (k) return k;
    }
  }
  return null;
}

function kindFromUrlExtension(url: string): "image" | "video" | "audio" | null {
  const ext = extensionFromMediaUrl(url);
  if (!ext) return null;

  const image = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg"]);
  const video = new Set(["mp4", "webm", "mov", "m4v", "avi", "mkv"]);
  const audio = new Set(["mp3", "wav", "m4a", "aac", "ogg", "flac"]);

  if (image.has(ext)) return "image";
  if (video.has(ext)) return "video";
  if (audio.has(ext)) return "audio";
  return null;
}

/**
 * 推断节点首条媒体的种类。
 * 优先级：data.uploadedFileType → result 首条对象 metadata（mime 等）→ URL 扩展名兜底。
 */
export function getNodePrimaryMediaKind(
  node: Pick<Node, "type" | "data">,
): "image" | "video" | "audio" | null {
  const data = node.data as Record<string, unknown> | undefined;
  if (!data) return null;

  if (node.type === "processedVideoNode") {
    return "video";
  }

  const uft = data.uploadedFileType;
  if (uft === "image" || uft === "video" || uft === "audio") {
    return uft;
  }
  if (typeof uft === "string") {
    const lower = uft.trim().toLowerCase();
    if (lower === "image" || lower === "video" || lower === "audio") {
      return lower as "image" | "video" | "audio";
    }
  }

  const result = data.result as string | undefined;
  if (result && result.startsWith("[")) {
    try {
      const parsed = JSON.parse(result) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const first = parsed[0];
        if (typeof first === "object" && first !== null) {
          const metaKind = kindFromFirstMediaMetadata(first as Record<string, unknown>);
          if (metaKind) return metaKind;
        }
      }
    } catch {
      // 走 URL 兜底
    }
  }

  const media = parseMediaObjects(result);
  const url = media[0]?.url;
  if (!url || typeof url !== "string") return null;

  return kindFromUrlExtension(url);
}

/**
 * 框选批量：选中 groupNode 时展开其直接子节点；选中普通节点直接纳入；按 id 去重。
 * groupNode 自身不进入结果，仅作展开容器。
 */
export function expandBatchCandidateNodes(
  allNodes: Node[],
  selectedNodes: Node[],
): Node[] {
  const seen = new Set<string>();
  const out: Node[] = [];

  for (const n of selectedNodes) {
    if (n.type === "groupNode") {
      for (const child of allNodes) {
        if (child.parentId === n.id && !seen.has(child.id)) {
          seen.add(child.id);
          out.push(child);
        }
      }
    } else {
      if (!seen.has(n.id)) {
        seen.add(n.id);
        out.push(n);
      }
    }
  }

  return out;
}

/**
 * 具备「首条媒体可下载」能力的节点类型（与单节点工具栏 download 一致）。
 */
export const DOWNLOAD_CAPABLE_NODE_TYPES = new Set<string>([
  "imageNode",
  "videoNode",
  "audioNode",
  "uploadNode",
  "processedImageNode",
  "processedVideoNode",
  "processedAudioNode",
  "panoramaNode",
]);

export function isDownloadCapableNodeType(type: string | undefined): boolean {
  if (!type) return false;
  return DOWNLOAD_CAPABLE_NODE_TYPES.has(type);
}

/** 提取节点首条可下载 URL（与单节点 download 行为一致：只取第一个媒体） */
export function getNodePrimaryDownloadUrl(
  node: Pick<Node, "type" | "data">,
): string | null {
  if (!isDownloadCapableNodeType(node.type)) return null;

  const data = node.data as Record<string, unknown> | undefined;
  const media = parseMediaObjects(data?.result as string | undefined);
  const url = media[0]?.url;
  return typeof url === "string" && url.length > 0 ? url : null;
}

export function canDownloadNode(node: Pick<Node, "type" | "data">): boolean {
  return !!getNodePrimaryDownloadUrl(node);
}

const SUBJECT_IMAGE_NODE_TYPES = new Set(["imageNode", "processedImageNode", "uploadNode"]);
const SUBJECT_VIDEO_NODE_TYPES = new Set(["videoNode", "processedVideoNode", "uploadNode"]);
const SUBJECT_AUDIO_NODE_TYPES = new Set(["audioNode", "processedAudioNode", "uploadNode"]);

export type NodeSubjectMedia = {
  kind: "image" | "video" | "audio";
  url: string;
  fileName: string;
  id: string;
};

/** 画布节点能否保存到主体库：图片、视频、音频，或上传后的图片/视频/音频。 */
export function getNodeSubjectMedia(
  node: Pick<Node, "type" | "data">,
): NodeSubjectMedia | null {
  if (!node.type) return null;

  const data = node.data as Record<string, unknown> | undefined;
  const media = parseMediaObjects(data?.result as string | undefined);
  const url = media[0]?.url;
  if (typeof url !== "string" || url.length === 0) return null;

  const rawName = typeof data?.name === "string" ? data.name.trim() : "";
  const id = media[0]?.assetId || url;

  if (SUBJECT_VIDEO_NODE_TYPES.has(node.type)) {
    const kind = node.type === "uploadNode" ? getNodePrimaryMediaKind(node) : "video";
    if (kind === "video") {
      return { kind: "video", url, fileName: rawName || "video", id };
    }
  }

  if (SUBJECT_AUDIO_NODE_TYPES.has(node.type)) {
    const kind = node.type === "uploadNode" ? getNodePrimaryMediaKind(node) : "audio";
    if (kind === "audio") {
      return { kind: "audio", url, fileName: rawName || "audio", id };
    }
  }

  if (!SUBJECT_IMAGE_NODE_TYPES.has(node.type)) return null;
  if (node.type === "uploadNode") {
    const kind = getNodePrimaryMediaKind(node);
    if (kind === "video" || kind === "audio") return null;
  }

  return {
    kind: "image",
    url,
    fileName: rawName || "image",
    id,
  };
}

/** 画布节点能否保存到主体库：图片节点，或上传后的图片。 */
export function getNodeSubjectImage(
  node: Pick<Node, "type" | "data">,
): { url: string; fileName: string; id: string } | null {
  const media = getNodeSubjectMedia(node);
  if (!media || media.kind !== "image") return null;
  return { url: media.url, fileName: media.fileName, id: media.id };
}

/** 下载文件名用的节点名：优先已保存名称，否则用标题栏默认名。 */
export function readNodeDownloadName(node: Pick<Node, "type" | "data">): string {
  const data = node.data as { name?: unknown } | undefined;
  const raw = typeof data?.name === "string" ? data.name.trim() : "";
  if (raw) return raw;
  if (node.type && node.type in NODE_TYPES) {
    return getNodeTypeDefaultName(node.type as NodeType);
  }
  return "";
}

export type DownloadBulkItem = {
  node: Node;
  url: string;
};

/**
 * 从候选节点提取批量下载条目：能力过滤 + 按 nodeId 去重（保留首次出现顺序）。
 * 同一 URL 来自不同节点时仍各下载一份，避免「第二个节点未下载」。
 */
export function extractDownloadItemsForBulk(
  candidateNodes: Node[],
): DownloadBulkItem[] {
  const seenNodeIds = new Set<string>();
  const items: DownloadBulkItem[] = [];

  for (const node of candidateNodes) {
    if (seenNodeIds.has(node.id)) continue;
    const url = getNodePrimaryDownloadUrl(node);
    if (!url) continue;
    seenNodeIds.add(node.id);
    items.push({ node, url });
  }

  return items;
}

/** @deprecated 请使用 extractDownloadItemsForBulk */
export function extractDownloadUrlsForBulk(candidateNodes: Node[]): string[] {
  return extractDownloadItemsForBulk(candidateNodes).map((item) => item.url);
}
