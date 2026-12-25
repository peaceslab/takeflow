import type { AgentArtifact } from "@canvas/lib/api/agent";
import { getNodeTypeDefaultName } from "@canvas/lib/flow/constants";

export type AgentGenerationSnapshot = {
  schemaVersion: "1.0";
  mediaType: "image" | "video";
  capabilityId: "generate_image" | "generate_video";
  prompt: string;
  modelId: string;
  mode?: string;
  parameters?: Record<string, string | number | boolean>;
  sourceAssets?: Array<{
    assetId: string;
    mediaType: "image" | "video" | "audio";
    role: string;
    order: number;
  }>;
};

export function sanitizeGenerationSnapshotParameters(
  raw: Record<string, unknown>,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!key || /url|token|secret|key|authorization|cookie/i.test(key)) continue;
    if (typeof value === "string" && value.trim()) {
      out[key] = value.trim().slice(0, 500);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    }
  }
  return out;
}

export function parseArtifactGenerationSnapshot(
  artifact: AgentArtifact,
): AgentGenerationSnapshot | null {
  const raw = artifact.generationSnapshot;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (row.schemaVersion !== "1.0") return null;
  if (row.mediaType !== "image" && row.mediaType !== "video") return null;
  if (row.capabilityId !== "generate_image" && row.capabilityId !== "generate_video") {
    return null;
  }
  if (typeof row.prompt !== "string" || !row.prompt.trim()) return null;
  if (typeof row.modelId !== "string" || !row.modelId.trim()) return null;
  const parameters =
    row.parameters && typeof row.parameters === "object" && !Array.isArray(row.parameters)
      ? sanitizeGenerationSnapshotParameters(row.parameters as Record<string, unknown>)
      : undefined;
  const sourceAssets = parseSnapshotSourceAssets(row.sourceAssets);
  return {
    schemaVersion: "1.0",
    mediaType: row.mediaType,
    capabilityId: row.capabilityId,
    prompt: row.prompt.trim(),
    modelId: row.modelId.trim(),
    ...(typeof row.mode === "string" && row.mode.trim() ? { mode: row.mode.trim() } : {}),
    ...(parameters && Object.keys(parameters).length > 0 ? { parameters } : {}),
    ...(sourceAssets.length > 0 ? { sourceAssets } : {}),
  };
}

function parseSnapshotSourceAssets(
  raw: unknown,
): NonNullable<AgentGenerationSnapshot["sourceAssets"]> {
  if (!Array.isArray(raw)) return [];
  const out: NonNullable<AgentGenerationSnapshot["sourceAssets"]> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.assetId !== "string" || !row.assetId.trim()) continue;
    if (row.mediaType !== "image" && row.mediaType !== "video" && row.mediaType !== "audio") {
      continue;
    }
    if (typeof row.role !== "string" || !row.role.trim()) continue;
    if (typeof row.order !== "number" || !Number.isFinite(row.order)) continue;
    out.push({
      assetId: row.assetId.trim(),
      mediaType: row.mediaType,
      role: row.role.trim(),
      order: row.order,
    });
  }
  return out.sort((a, b) => a.order - b.order);
}

export function buildCanvasNodeDataFromGenerationSnapshot(
  snapshot: AgentGenerationSnapshot | null,
): Record<string, unknown> {
  if (!snapshot) return {};
  const params = snapshot.parameters ?? {};
  // Agent generation modelId shares the canvas provider id namespace in this product.
  const provider = snapshot.modelId;
  const sourceAssetIds =
    snapshot.sourceAssets?.map((asset) => asset.assetId).filter(Boolean) ?? [];
  if (snapshot.mediaType === "video") {
    return {
      prompt: snapshot.prompt,
      provider,
      ...(snapshot.mode ? { videoMode: snapshot.mode } : {}),
      ...(typeof params.aspectRatio === "string" ? { videoAspectRatio: params.aspectRatio } : {}),
      ...(typeof params.durationSeconds === "number"
        ? { videoDuration: params.durationSeconds }
        : {}),
      ...(typeof params.resolution === "string" ? { videoResolution: params.resolution } : {}),
      ...(typeof params.hasSound === "boolean" ? { hasSound: params.hasSound } : {}),
      ...(typeof params.outputFormat === "string" ? { outputFormat: params.outputFormat } : {}),
      ...(sourceAssetIds.length > 0 ? { sourceAssetIds } : {}),
    };
  }
  return {
    prompt: snapshot.prompt,
    provider,
    ...(typeof params.aspectRatio === "string" ? { aspectRatio: params.aspectRatio } : {}),
    ...(typeof params.resolution === "string" ? { resolution: params.resolution } : {}),
    ...(typeof params.imageCount === "number" ? { imageCount: params.imageCount } : {}),
    ...(typeof params.quality === "string" ? { quality: params.quality } : {}),
    ...(sourceAssetIds.length > 0 ? { sourceAssetIds } : {}),
  };
}

/** Storyboard title when present; otherwise the canvas node type's default name. */
export function resolveAgentMediaNodeName(input: {
  mediaType: "image" | "video";
  shotTitle?: string | null;
}): string {
  const title = typeof input.shotTitle === "string" ? input.shotTitle.trim().slice(0, 200) : "";
  if (title) return title;
  return getNodeTypeDefaultName(input.mediaType === "video" ? "videoNode" : "imageNode");
}

/** Node data for an in-flight Agent image/video node. Maps snapshot fields the node panel reads. */
export function buildAgentGeneratingNodeData(input: {
  mediaType: "image" | "video";
  generationData: Record<string, unknown>;
  shotTitle?: string | null;
}): Record<string, unknown> {
  const snapshot = parseArtifactGenerationSnapshot({
    generationSnapshot: input.generationData,
  } as AgentArtifact);
  const canvasData = buildCanvasNodeDataFromGenerationSnapshot(snapshot);
  const prompt =
    typeof canvasData.prompt === "string"
      ? canvasData.prompt
      : typeof input.generationData.prompt === "string"
        ? input.generationData.prompt
        : "";
  const data: Record<string, unknown> = {
    ...canvasData,
    inheritLastNodeConfig: false,
    status: "pending",
    name: resolveAgentMediaNodeName({
      mediaType: input.mediaType,
      shotTitle: input.shotTitle,
    }),
    prompt,
  };
  if (input.mediaType === "image" && data.imageCount == null) {
    data.imageCount = 1;
  }
  return data;
}
