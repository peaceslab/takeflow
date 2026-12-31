import type { Edge, Node } from "@xyflow/react";

import {
  NODE_TYPES,
  getNodeTypeDefaultName,
  untitledNodeName,
  type NodeType,
} from "@canvas/lib/flow/constants";
import { getNodePrimaryMediaKind } from "@canvas/lib/flow/nodeCapabilities";
import { resolveConnectableNodeSize } from "@canvas/lib/flow/nodeHandles";

type VideoModeCaps = {
  value: string;
  /** 能力表下发的输入槽位 id；有它时优先按槽位判定。 */
  slots?: string[];
  supportsVideoReference?: boolean;
  supportsAudioReference?: boolean;
  minVideos?: number;
  maxVideos?: number;
};

type ProviderWithVideoModes = {
  id: string;
  supportedVideoModes?: VideoModeCaps[];
};

export type VideoReferenceCaps = {
  video: boolean;
  audio: boolean;
};

type FlowEdgeEnds = Pick<Edge, "source" | "target">;
type FlowNodeRef = Pick<Node, "id" | "type" | "width" | "height" | "data">;

export function referenceNodeLabel(node: Pick<Node, "type" | "data">): string {
  const raw = typeof node.data?.name === "string" ? node.data.name.trim() : "";
  if (raw) return raw;
  const type = node.type ?? "";
  if (type in NODE_TYPES) return getNodeTypeDefaultName(type as NodeType);
  return untitledNodeName();
}

/** 已经连到当前节点输入侧的前置节点。 */
export function predecessorIdSet(edges: FlowEdgeEnds[], anchorId: string): Set<string> {
  const ids = new Set<string>();
  for (const edge of edges) {
    if (edge.target === anchorId && edge.source !== anchorId) ids.add(edge.source);
  }
  return ids;
}

/** 从 startId 沿输出边能走到的节点。包含这些节点再连回 startId 会成环。 */
export function idsReachableFrom(startId: string, edges: FlowEdgeEnds[]): Set<string> {
  const nextBySource = new Map<string, string[]>();
  for (const edge of edges) {
    const list = nextBySource.get(edge.source);
    if (list) list.push(edge.target);
    else nextBySource.set(edge.source, [edge.target]);
  }
  const seen = new Set<string>();
  const stack = [...(nextBySource.get(startId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const next = nextBySource.get(id);
    if (!next) continue;
    for (const target of next) {
      if (!seen.has(target)) stack.push(target);
    }
  }
  return seen;
}

type ReferenceAnchorKind = "image" | "video" | "audio" | "text";
type ReferenceSourceKind = "text" | "image" | "video" | "audio" | "unknown" | "none";

function dataRecord(node: FlowNodeRef): Record<string, unknown> | null {
  const data = node.data;
  if (!data || typeof data !== "object") return null;
  return data as Record<string, unknown>;
}

function dataString(node: FlowNodeRef, key: string): string {
  const value = dataRecord(node)?.[key];
  return typeof value === "string" ? value : "";
}

/** 操作区实际会消费的参考类型。全景和图片一样只用文本和图片。 */
export function referenceAnchorKind(node: FlowNodeRef): ReferenceAnchorKind | null {
  switch (node.type) {
    case "imageNode":
    case "panoramaNode":
      return "image";
    case "videoNode":
      return "video";
    case "audioNode":
      return "audio";
    case "textNode":
      return "text";
    default:
      return null;
  }
}

function referenceSourceKind(node: FlowNodeRef): ReferenceSourceKind {
  switch (node.type) {
    case "textNode":
      return "text";
    case "imageNode":
    case "processedImageNode":
      return "image";
    case "videoNode":
    case "processedVideoNode":
      return "video";
    case "audioNode":
    case "processedAudioNode":
      return "audio";
    case "uploadNode":
      return getNodePrimaryMediaKind(node) ?? "unknown";
    default:
      return "none";
  }
}

/**
 * 当前视频模式会不会把视频、音频画进操作区。
 * 判定顺序：能力表下发的槽位 → 旧字段。模式还没解析出来时一律放行（fail-open），
 * 与图片参考始终可选保持一致，避免点选时「无反应」。
 */
export function videoModeReferenceCaps(
  config: VideoModeCaps | undefined,
): VideoReferenceCaps {
  if (!config) return { video: true, audio: true };
  const slots = config.slots ?? [];
  return {
    video:
      slots.some((id) => id.startsWith("video.")) ||
      config.supportsVideoReference === true ||
      config.minVideos !== undefined ||
      config.maxVideos !== undefined,
    audio:
      slots.some((id) => id.startsWith("audio.")) ||
      config.supportsAudioReference === true,
  };
}

/** 用已落库的模式兜底。视频节点挂载后会改用操作区当前模式。 */
export function resolveVideoReferenceCaps(
  anchor: FlowNodeRef,
  providers: ProviderWithVideoModes[],
): VideoReferenceCaps {
  if (anchor.type !== "videoNode") return { video: false, audio: false };
  const providerId = dataString(anchor, "provider");
  const mode = dataString(anchor, "videoMode");
  const config = providers
    .find((provider) => provider.id === providerId)
    ?.supportedVideoModes?.find((item) => item.value === mode);
  return videoModeReferenceCaps(config);
}

/**
 * 当前操作区会不会用到这个节点。
 * 还没看出类型的上传节点先允许选择；分组、导演等没有参考内容的节点不可用。
 */
export function isReferenceSourceUsable(
  source: FlowNodeRef,
  anchor: FlowNodeRef,
  videoCaps: VideoReferenceCaps,
): boolean {
  const anchorKind = referenceAnchorKind(anchor);
  if (!anchorKind) return true;
  const sourceKind = referenceSourceKind(source);
  if (sourceKind === "unknown") return true;
  if (sourceKind === "none") return false;
  if (sourceKind === "text") return true;
  if (anchorKind === "text") {
    return (
      sourceKind === "image" ||
      sourceKind === "video" ||
      sourceKind === "audio"
    );
  }
  if (anchorKind === "image") return sourceKind === "image";
  if (anchorKind === "audio") return sourceKind === "audio";
  if (sourceKind === "image") return true;
  if (sourceKind === "video") return videoCaps.video;
  if (sourceKind === "audio") return videoCaps.audio;
  return false;
}

export type ReferencePickKind = "predecessor" | "candidate" | "disabled";

/** 参考模式下这个节点该盖哪一层。null 表示不盖，点击仍落到节点本身。 */
export function referencePickKind(
  candidate: FlowNodeRef,
  anchor: FlowNodeRef,
  reachableFromAnchor: Set<string>,
  predecessors: Set<string>,
  videoCaps: VideoReferenceCaps,
): ReferencePickKind | null {
  if (candidate.id === anchor.id) return null;
  if (!isReferenceSourceUsable(candidate, anchor, videoCaps)) {
    return resolveConnectableNodeSize(candidate) ? "disabled" : null;
  }
  if (predecessors.has(candidate.id)) return "predecessor";
  if (canConnectAsPredecessor(candidate, anchor, reachableFromAnchor, predecessors)) {
    return "candidate";
  }
  return null;
}

/**
 * 能否作为当前节点的新前置：双方都有左右连接点，不是自己，尚未连入，连上也不会成环。
 * 类型是否用得上由 isReferenceSourceUsable 另判。
 */
export function canConnectAsPredecessor(
  candidate: FlowNodeRef,
  anchor: FlowNodeRef,
  reachableFromAnchor: Set<string>,
  predecessors: Set<string>,
): boolean {
  if (candidate.id === anchor.id) return false;
  if (predecessors.has(candidate.id)) return false;
  if (reachableFromAnchor.has(candidate.id)) return false;
  if (!resolveConnectableNodeSize(candidate)) return false;
  if (!resolveConnectableNodeSize(anchor)) return false;
  return true;
}
