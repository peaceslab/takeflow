import { parseMediaObjects } from "@canvas/lib/result-parser";

export const CLIP_TIMELINE_NODE_TYPE = "clipTimelineNode" as const;
export const CLIP_TIMELINE_MIN_TRIM_SEC = 1;
export const CLIP_TIMELINE_MIN_SPLIT_SEC = 1;

const BLOCKED_PICK_STATUSES = new Set(["pending", "processing", "failed"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "avi", "mkv"]);

export type ClipTimelineSegment = {
  id: string;
  sourceNodeId: string;
  sourceUrl: string;
  sourceDuration: number;
  trimStart: number;
  trimEnd: number;
};

export type ClipTimelineHit =
  | { kind: "segment"; index: number }
  | { kind: "boundary"; beforeIndex: number | null; afterIndex: number | null };

export type ClipTimelinePickNode = {
  data?: {
    status?: unknown;
    result?: unknown;
    uploadedFileType?: unknown;
  } | null;
};

function segmentDuration(segment: ClipTimelineSegment): number {
  return segment.trimEnd - segment.trimStart;
}

export function timelineDuration(segments: ClipTimelineSegment[]): number {
  return segments.reduce((sum, segment) => sum + segmentDuration(segment), 0);
}

export function segmentTimelineRange(
  segments: ClipTimelineSegment[],
  index: number,
): { start: number; end: number } {
  let start = 0;
  for (let i = 0; i < index; i++) {
    start += segmentDuration(segments[i]);
  }
  return { start, end: start + segmentDuration(segments[index]) };
}

export function hitClipTimeline(
  segments: ClipTimelineSegment[],
  time: number,
): ClipTimelineHit {
  let start = 0;
  for (let i = 0; i < segments.length; i++) {
    const end = start + segmentDuration(segments[i]);
    const hasNext = i < segments.length - 1;
    if (time === end && hasNext) {
      return { kind: "boundary", beforeIndex: i, afterIndex: i + 1 };
    }
    if (start <= time && time < end) {
      return { kind: "segment", index: i };
    }
    start = end;
  }
  return {
    kind: "boundary",
    beforeIndex: segments.length > 0 ? segments.length - 1 : null,
    afterIndex: null,
  };
}

export function canSplitClipTimeline(
  segments: ClipTimelineSegment[],
  playhead: number,
): boolean {
  const hit = hitClipTimeline(segments, playhead);
  if (hit.kind !== "segment") return false;
  const range = segmentTimelineRange(segments, hit.index);
  return (
    playhead - range.start >= CLIP_TIMELINE_MIN_SPLIT_SEC &&
    range.end - playhead >= CLIP_TIMELINE_MIN_SPLIT_SEC
  );
}

export function splitClipTimeline(
  segments: ClipTimelineSegment[],
  playhead: number,
): ClipTimelineSegment[] {
  if (!canSplitClipTimeline(segments, playhead)) return segments;
  const hit = hitClipTimeline(segments, playhead);
  if (hit.kind !== "segment") return segments;
  const target = segments[hit.index];
  const range = segmentTimelineRange(segments, hit.index);
  const cut = target.trimStart + (playhead - range.start);
  const left: ClipTimelineSegment = {
    ...target,
    id: crypto.randomUUID(),
    trimEnd: cut,
  };
  const right: ClipTimelineSegment = {
    ...target,
    id: crypto.randomUUID(),
    trimStart: cut,
  };
  return [
    ...segments.slice(0, hit.index),
    left,
    right,
    ...segments.slice(hit.index + 1),
  ];
}

const clipTimelineShownPlayheads = new Map<string, number>();

/** 时间线正在画的实线。播放中的 live 值还没写进节点 data。 */
export function setClipTimelineShownPlayhead(
  nodeId: string,
  playhead: number,
): void {
  if (!Number.isFinite(playhead) || playhead < 0) return;
  clipTimelineShownPlayheads.set(nodeId, playhead);
}

export function clearClipTimelineShownPlayhead(nodeId: string): void {
  clipTimelineShownPlayheads.delete(nodeId);
}

export function readClipTimelineShownPlayhead(nodeId: string): number | null {
  const value = clipTimelineShownPlayheads.get(nodeId);
  return value == null ? null : value;
}

/**
 * 播放中删掉片段后，写回的 playhead 可能和删除前保存的值相同。
 * 这时仍要丢掉 live 实线，否则下一次删除还打在删除前的时间上。
 */
export function shouldAdoptPlayheadAfterClipDelete(args: {
  previousSegmentCount: number;
  nextSegmentCount: number;
  livePlayhead: number | null;
  previousSavedPlayhead: number;
  nextPlayhead: number;
}): boolean {
  if (!(args.nextSegmentCount < args.previousSegmentCount)) return false;
  if (args.livePlayhead == null || !Number.isFinite(args.livePlayhead)) {
    return false;
  }
  if (!Number.isFinite(args.nextPlayhead)) return false;
  // previousSavedPlayhead === nextPlayhead 时也要采纳，调用方不能拿相等提前返回。
  return Number.isFinite(args.previousSavedPlayhead);
}

/** 删除用屏幕上的播放头；没有实线时才退回已保存的 playhead。 */
export function playheadForClipTimelineDelete(
  savedPlayhead: number,
  shownPlayhead: number | null,
): number {
  if (
    shownPlayhead != null &&
    Number.isFinite(shownPlayhead) &&
    shownPlayhead >= 0
  ) {
    return shownPlayhead;
  }
  return savedPlayhead;
}

export function resolveClipTimelineDelete(
  segments: ClipTimelineSegment[],
  playhead: number,
): { segments: ClipTimelineSegment[]; playhead: number; deleteNode: boolean } {
  if (segments.length === 0) {
    return { segments: [], playhead: 0, deleteNode: true };
  }

  const hit = hitClipTimeline(segments, playhead);
  let removeIndex: number | null = null;
  if (hit.kind === "segment") {
    removeIndex = hit.index;
  } else if (hit.beforeIndex != null) {
    removeIndex = hit.beforeIndex;
  } else if (hit.afterIndex != null) {
    removeIndex = hit.afterIndex;
  }

  if (removeIndex == null) {
    return { segments, playhead, deleteNode: false };
  }

  const range = segmentTimelineRange(segments, removeIndex);
  const nextPlayhead =
    hit.kind === "boundary" && hit.beforeIndex == null ? 0 : range.start;
  return {
    segments: segments.filter((_, index) => index !== removeIndex),
    playhead: nextPlayhead,
    deleteNode: false,
  };
}

export function moveClipTimelineSegment(
  segments: ClipTimelineSegment[],
  fromIndex: number,
  toIndex: number,
): ClipTimelineSegment[] {
  const next = segments.slice();
  const [item] = next.splice(fromIndex, 1);
  if (item === undefined) return segments.slice();
  next.splice(toIndex, 0, item);
  return next;
}

export function clampClipTimelineTrim(
  segment: ClipTimelineSegment,
  trimStart: number,
  trimEnd: number,
): { trimStart: number; trimEnd: number } {
  const sourceEnd =
    Number.isFinite(segment.sourceDuration) && segment.sourceDuration > 0
      ? segment.sourceDuration
      : Math.max(segment.trimEnd, 0);
  const boundEnd = Math.max(sourceEnd, segment.trimEnd, 0);

  let nextStart = Number.isFinite(trimStart) ? trimStart : segment.trimStart;
  let nextEnd = Number.isFinite(trimEnd) ? trimEnd : segment.trimEnd;
  nextStart = Math.min(Math.max(nextStart, 0), boundEnd);
  nextEnd = Math.min(Math.max(nextEnd, 0), boundEnd);
  if (nextEnd < nextStart) {
    const swap = nextStart;
    nextStart = nextEnd;
    nextEnd = swap;
  }

  if (boundEnd < CLIP_TIMELINE_MIN_TRIM_SEC) {
    return { trimStart: 0, trimEnd: roundTrim(boundEnd) };
  }
  if (nextEnd - nextStart < CLIP_TIMELINE_MIN_TRIM_SEC) {
    if (nextStart + CLIP_TIMELINE_MIN_TRIM_SEC <= boundEnd) {
      nextEnd = nextStart + CLIP_TIMELINE_MIN_TRIM_SEC;
    } else {
      nextEnd = boundEnd;
      nextStart = Math.max(0, boundEnd - CLIP_TIMELINE_MIN_TRIM_SEC);
    }
  }

  return { trimStart: roundTrim(nextStart), trimEnd: roundTrim(nextEnd) };
}

function roundTrim(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function hasPlayableVideo(node: ClipTimelinePickNode): boolean {
  const data = node?.data;
  const result = typeof data?.result === "string" ? data.result : undefined;
  const url = parseMediaObjects(result)[0]?.url;
  if (!url) return false;
  if (data?.uploadedFileType === "video") return true;
  const withoutQuery = url.split("?")[0] ?? url;
  const lastSegment = withoutQuery.split("/").pop() ?? "";
  const dot = lastSegment.lastIndexOf(".");
  if (dot === -1) return false;
  return VIDEO_EXTENSIONS.has(lastSegment.slice(dot + 1).toLowerCase());
}

export function canPickNodeForClipTimeline(node: ClipTimelinePickNode): boolean {
  const status = node?.data?.status;
  if (typeof status === "string" && BLOCKED_PICK_STATUSES.has(status)) {
    return false;
  }
  return hasPlayableVideo(node);
}

export type ClipTimelinePickBlock = "status" | "no-video" | "duration-pending";

/** 能加入时返回 null。有视频但时长还没补齐时返回 duration-pending。 */
export function clipTimelinePickBlockReason(
  node: ClipTimelinePickNode,
): ClipTimelinePickBlock | null {
  const status = node?.data?.status;
  if (typeof status === "string" && BLOCKED_PICK_STATUSES.has(status)) {
    return "status";
  }
  if (!hasPlayableVideo(node)) return "no-video";
  if (!readClipTimelinePickSource(node)) return "duration-pending";
  return null;
}

function positiveFiniteDuration(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

/**
 * 取第一条视频。result 里没有有限正时长时返回 null，调用方不要追加。
 * 同一地址上已补齐的 duration 可以用，避免写成 trimEnd 0。
 */
export function readClipTimelinePickSource(
  node: ClipTimelinePickNode,
): { url: string; duration: number } | null {
  const result = typeof node.data?.result === "string" ? node.data.result : undefined;
  const objects = parseMediaObjects(result);
  const first = objects[0];
  if (!first?.url) return null;
  const filled = objects.find(
    (item) => item.url === first.url && positiveFiniteDuration(item.duration) != null,
  );
  const duration = positiveFiniteDuration(filled?.duration);
  if (duration == null) return null;
  return { url: first.url, duration };
}

export function createClipTimelineSegment(input: {
  id: string;
  sourceNodeId: string;
  sourceUrl: string;
  sourceDuration: number;
}): ClipTimelineSegment {
  return {
    id: input.id,
    sourceNodeId: input.sourceNodeId,
    sourceUrl: input.sourceUrl,
    sourceDuration: input.sourceDuration,
    trimStart: 0,
    trimEnd: input.sourceDuration,
  };
}
