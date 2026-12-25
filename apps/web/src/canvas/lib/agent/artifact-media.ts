import { serializeMediaResult, parseMediaObjects } from "@canvas/lib/result-parser";
import { sanitizeMarkdownHref } from "@canvas/lib/agent/safe-markdown";
import type { AgentArtifact } from "@canvas/lib/api/agent";
import { getAsset } from "@canvas/lib/api/assets";

function metaRecord(artifact: AgentArtifact): Record<string, unknown> | null {
  const meta = artifact.displayMetadata;
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    return meta as Record<string, unknown>;
  }
  return null;
}

/**
 * Detect temporary / credentialed media URLs (must not be treated as durable preview).
 * Mirrors Agent sanitizeArtifactDisplayMetadata signed-query rules.
 */
export function isSignedOrCredentialedMediaUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return true;
  }
  const exact = new Set([
    "sig",
    "signature",
    "token",
    "access_token",
    "expires",
    "expires_in",
    "ossaccesskeyid",
    "security-token",
    "securitytoken",
  ]);
  for (const key of parsed.searchParams.keys()) {
    const lower = key.toLowerCase();
    if (exact.has(lower)) return true;
    if (lower.startsWith("x-oss-") || lower.startsWith("x-amz-")) return true;
  }
  return false;
}

export function isStablePublicMediaUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return !isSignedOrCredentialedMediaUrl(trimmed);
}

/** Prefer durable displayMetadata.url; otherwise fetch via existing Asset API. */
export async function resolveArtifactAccessibleUrl(
  artifact: AgentArtifact,
  fetchAsset: (assetId: string) => Promise<{ oss_url?: string | null }> = getAsset,
): Promise<string | null> {
  const meta = metaRecord(artifact);
  if (meta && typeof meta.url === "string") {
    const fromMeta = sanitizeMarkdownHref(String(meta.url));
    if (fromMeta && isStablePublicMediaUrl(fromMeta)) {
      return fromMeta;
    }
  }
  const assetId = artifact.assetId ? String(artifact.assetId) : null;
  if (!assetId) return null;
  try {
    const asset = await fetchAsset(assetId);
    const oss = typeof asset.oss_url === "string" ? asset.oss_url.trim() : "";
    if (!oss) return null;
    const sanitized = sanitizeMarkdownHref(oss);
    if (!sanitized || !isStablePublicMediaUrl(sanitized)) return null;
    return sanitized;
  } catch {
    return null;
  }
}

/** Build imageNode result using project media protocol ({url, assetId}). */
export function buildAgentImageNodeResult(artifact: AgentArtifact): string | null {
  const meta = metaRecord(artifact);
  const assetId = artifact.assetId ? String(artifact.assetId) : null;
  let url: string | null = null;
  if (meta && typeof meta.url === "string") {
    const candidate = sanitizeMarkdownHref(String(meta.url));
    if (candidate && isStablePublicMediaUrl(candidate)) {
      url = candidate;
    }
  }
  if (!url || !assetId) return null;
  const serialized = serializeMediaResult([{ url, assetId }]);
  if (!parseMediaObjects(serialized).some((m) => m.url && m.assetId)) {
    return null;
  }
  return serialized;
}

/** Build videoNode result using project media protocol ({url, assetId, duration?}). */
export function buildAgentVideoNodeResult(artifact: AgentArtifact): string | null {
  const meta = metaRecord(artifact);
  const assetId = artifact.assetId ? String(artifact.assetId) : null;
  let url: string | null = null;
  if (meta && typeof meta.url === "string") {
    const candidate = sanitizeMarkdownHref(String(meta.url));
    if (candidate && isStablePublicMediaUrl(candidate)) {
      url = candidate;
    }
  }
  if (!url || !assetId) return null;
  const durationRaw = meta?.duration ?? meta?.durationSeconds;
  const duration =
    typeof durationRaw === "number" && Number.isFinite(durationRaw) && durationRaw > 0
      ? durationRaw
      : undefined;
  const serialized = serializeMediaResult([
    duration != null ? { url, assetId, duration } : { url, assetId },
  ]);
  if (!parseMediaObjects(serialized).some((m) => m.url && m.assetId)) {
    return null;
  }
  return serialized;
}

/** Async media result: refresh URL from Asset API when metadata lacks a durable URL. */
export async function buildAgentMediaNodeResultAsync(
  artifact: AgentArtifact,
  fetchAsset?: (assetId: string) => Promise<{ oss_url?: string | null }>,
): Promise<string | null> {
  const sync = buildAgentMediaNodeResult(artifact);
  if (sync) return sync;
  const assetId = artifact.assetId ? String(artifact.assetId) : null;
  if (!assetId) return null;
  const url = await resolveArtifactAccessibleUrl(artifact, fetchAsset);
  if (!url) return null;
  const mediaType = resolveArtifactMediaType(artifact);
  const meta = metaRecord(artifact);
  const durationRaw = meta?.duration ?? meta?.durationSeconds;
  const duration =
    typeof durationRaw === "number" && Number.isFinite(durationRaw) && durationRaw > 0
      ? durationRaw
      : undefined;
  const payload =
    mediaType === "video" && duration != null
      ? [{ url, assetId, duration }]
      : [{ url, assetId }];
  const serialized = serializeMediaResult(payload);
  if (!parseMediaObjects(serialized).some((m) => m.url && m.assetId)) {
    return null;
  }
  return serialized;
}

export function resolveArtifactPreviewUrl(artifact: AgentArtifact): string | null {
  const meta = metaRecord(artifact);
  if (meta && typeof meta.url === "string") {
    const candidate = sanitizeMarkdownHref(String(meta.url));
    if (candidate && isStablePublicMediaUrl(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveArtifactPosterUrl(artifact: AgentArtifact): string | null {
  const meta = metaRecord(artifact);
  if (!meta) return null;
  const poster =
    typeof meta.poster === "string"
      ? meta.poster
      : typeof meta.posterUrl === "string"
        ? meta.posterUrl
        : null;
  if (!poster) return null;
  const candidate = sanitizeMarkdownHref(poster);
  if (!candidate || !isStablePublicMediaUrl(candidate)) return null;
  return candidate;
}

export function resolveArtifactDurationSeconds(artifact: AgentArtifact): number | null {
  const meta = metaRecord(artifact);
  if (!meta) return null;
  const raw = meta.duration ?? meta.durationSeconds;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  return null;
}

export function resolveArtifactMediaType(artifact: AgentArtifact): "image" | "video" | "unknown" {
  const typed = artifact.artifactType;
  if (typed === "video" || typed === "image") return typed;
  const meta = metaRecord(artifact);
  if (meta?.mediaType === "video" || meta?.mediaType === "image") {
    return meta.mediaType;
  }
  return "unknown";
}

/** Media result string for canvas node creation (image or video). Sync path only. */
export function buildAgentMediaNodeResult(artifact: AgentArtifact): string | null {
  const mediaType = resolveArtifactMediaType(artifact);
  if (mediaType === "video") return buildAgentVideoNodeResult(artifact);
  return buildAgentImageNodeResult(artifact);
}

/**
 * Safe metadata for Artifact result report: omit signed URLs/posters.
 * Persist assetId + non-credential media fields only when URL is not durable.
 */
export function buildSafeArtifactDisplayMetadata(input: {
  assetId: string;
  mediaType: "image" | "video";
  url?: string | null;
  poster?: string | null;
  width?: number;
  height?: number;
  duration?: number;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {
    assetId: input.assetId,
    mediaType: input.mediaType,
  };
  if (input.url && isStablePublicMediaUrl(input.url)) {
    out.url = input.url;
  }
  if (input.poster && isStablePublicMediaUrl(input.poster)) {
    out.poster = input.poster;
  }
  if (typeof input.width === "number" && Number.isFinite(input.width)) {
    out.width = input.width;
  }
  if (typeof input.height === "number" && Number.isFinite(input.height)) {
    out.height = input.height;
  }
  if (typeof input.duration === "number" && Number.isFinite(input.duration)) {
    out.duration = input.duration;
    out.durationSeconds = input.duration;
  }
  return out;
}
