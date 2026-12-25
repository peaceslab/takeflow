/**
 * Deterministic canvas node type resolution for Agent (docs/25 Canvas Context).
 *
 * Single source of truth: thumbnails, draft `nodeType`, auto attachments and
 * Canvas Context all consume the value produced here, so the four consumers
 * cannot drift apart.
 *
 * Registered node types map statically. Only `uploadNode` is polymorphic, and
 * it is resolved from `data.uploadedFileType` written by the upload chain.
 * Substring matching on the raw type name is deliberately not used: it silently
 * classified `uploadNode` as `unknown` and would break again for any future
 * type whose name lacks a media keyword.
 */

import type { CanvasSelectedNode } from "@canvas/lib/api/agent/types";
import { parseMediaObjects } from "@canvas/lib/result-parser";

export type CanvasNodeType = CanvasSelectedNode["nodeType"];

/** Registered React Flow node types with a fixed media kind. */
const STATIC_NODE_TYPES: Readonly<Record<string, CanvasNodeType>> = {
  textNode: "text",
  imageNode: "image",
  processedImageNode: "image",
  videoNode: "video",
  processedVideoNode: "video",
  audioNode: "audio",
  processedAudioNode: "audio",
};

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "avif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "avi", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac", "ogg", "flac"]);

function normalizeUploadedFileType(raw: unknown): CanvasNodeType | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (value === "image" || value === "video" || value === "audio") return value;
  return null;
}

/** Extension of the URL pathname — query and hash must not be mistaken for one. */
function extensionFromUrlPathname(url: string): string {
  let pathname = url;
  try {
    pathname = new URL(url, "https://placeholder.invalid").pathname;
  } catch {
    pathname = url.split("#")[0]?.split("?")[0] ?? url;
  }
  const lastSegment = pathname.split("/").pop() ?? "";
  const dot = lastSegment.lastIndexOf(".");
  if (dot === -1) return "";
  return lastSegment.slice(dot + 1).toLowerCase();
}

/**
 * Conservative legacy compatibility for `uploadNode` rows saved before
 * `uploadedFileType` existed. Only the first media URL's pathname extension is
 * consulted; an unrecognised extension stays `unknown` rather than defaulting
 * to image.
 */
function uploadKindFromResultUrl(data: Record<string, unknown>): CanvasNodeType | null {
  const result = typeof data.result === "string" ? data.result : undefined;
  const url = parseMediaObjects(result)[0]?.url;
  if (typeof url !== "string" || !url) return null;

  const ext = extensionFromUrlPathname(url);
  if (!ext) return null;
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  if (AUDIO_EXTENSIONS.has(ext)) return "audio";
  return null;
}

/**
 * Resolve the Agent-facing media type of a canvas node.
 * Returns `unknown` whenever the kind cannot be established — never guesses.
 */
export function resolveCanvasNodeType(
  rawNodeType: string | undefined,
  data: Record<string, unknown> | undefined,
): CanvasNodeType {
  if (!rawNodeType) return "unknown";

  const staticType = STATIC_NODE_TYPES[rawNodeType];
  if (staticType) return staticType;

  if (rawNodeType === "uploadNode") {
    const nodeData = data ?? {};
    return (
      normalizeUploadedFileType(nodeData.uploadedFileType) ??
      uploadKindFromResultUrl(nodeData) ??
      "unknown"
    );
  }

  return "unknown";
}
