"use client";

import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useTranslations } from "next-intl";
import { useReactFlow, type NodeProps } from "@xyflow/react";
import { Download, Pause, Play, Scissors, X } from "lucide-react";
import { Card } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import { NodeTitleBar } from "@canvas/components/flow/NodeTitleBar";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useClipTimelineExport } from "@canvas/hooks/flow/useClipTimelineExport";
import { useClipTimelineFilmstrips } from "@canvas/hooks/flow/useClipTimelineFilmstrips";
import {
  canSplitClipTimeline,
  clampClipTimelineTrim,
  clearClipTimelineShownPlayhead,
  hitClipTimeline,
  moveClipTimelineSegment,
  segmentTimelineRange,
  setClipTimelineShownPlayhead,
  shouldAdoptPlayheadAfterClipDelete,
  splitClipTimeline,
  timelineDuration,
  type ClipTimelineSegment,
} from "@canvas/lib/flow/clipTimeline";
import {
  clipTimelineFilmstripCacheKey,
  selectClipTimelineFilmstripFrames,
  tileClipTimelineFilmstripFrames,
} from "@canvas/lib/flow/clipTimelineFilmstrip";
import {
  CLIP_TIMELINE_FRAME_PX,
  clientXToLocalX,
  clipTimelineContentWidth,
  clipTimelineMinorMarks,
  clipTimelinePlayheadX,
  clipTimelinePxPerSecond,
  clipTimelineRulerMarks,
  clipTimelineTimeAtX,
  clipTimelineSafeZoom,
  clipTimelineScrollLeft,
  clipTimelineWheelAction,
  formatClipTimelineRulerLabel,
  nextClipTimelineZoom,
  resolveClipTimelineRulerStep,
} from "@canvas/lib/flow/clipTimelineZoom";
import { cn } from "@canvas/lib/utils";

const CLIP_TIMELINE_DEFAULT_WIDTH = 640;
const CLIP_TIMELINE_DEFAULT_HEIGHT = 88;
const CLIP_TIMELINE_LEGACY_HEIGHT = 160;
const CLIP_TIMELINE_SEGMENT_GAP_PX = 2;
/** 片段后面的添加按钮：间距 + 32px 方块，避免被轨道裁掉。 */
const CLIP_TIMELINE_ADD_SLOT_PX = 40;
const CLIP_TIMELINE_TOOL_BUTTON_CLASS =
  "!border-transparent !bg-[#2f2f2f] !text-white !shadow-none hover:!bg-[#3a3a3a] hover:!text-white dark:!border-transparent dark:!bg-[#2f2f2f] dark:hover:!bg-[#3a3a3a] dark:hover:!text-white";
/** 卡片左右 padding 和边框，测量完成前用节点宽度扣掉这部分。 */
const CLIP_TIMELINE_TRACK_INSET_PX = 18;
const EMPTY_RULER_MARKS = [
  "00:00",
  "00:10",
  "00:20",
  "00:30",
  "00:40",
  "00:50",
] as const;
const PLAYHEAD_END_EPSILON_SEC = 0.04;
const PLAYHEAD_RESTART_EPSILON_SEC = 0.05;

type SegmentBox = { left: number; width: number };

type SeekTarget = {
  token: number;
  index: number;
  sourceUrl: string;
  sourceTime: number;
};

type TrimDrag = {
  pointerId: number;
  index: number;
  edge: "start" | "end";
  segment: ClipTimelineSegment;
  originX: number;
  width: number;
  baseSegments: ClipTimelineSegment[];
  latest: ClipTimelineSegment[];
};

type ReorderDrag = {
  pointerId: number;
  fromIndex: number;
  originX: number;
  originY: number;
  dragging: boolean;
  baseSegments: ClipTimelineSegment[];
  segmentEl: HTMLDivElement;
};

type ReorderVisual = {
  fromIndex: number;
  left: number;
  dx: number;
  width: number;
};

const REORDER_DRAG_THRESHOLD_PX = 4;

function readSegments(value: unknown): ClipTimelineSegment[] {
  return Array.isArray(value) ? (value as ClipTimelineSegment[]) : [];
}

function readPlayhead(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function formatTimelineClock(seconds: number): string {
  const safe =
    Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds + 1e-6) : 0;
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function segmentSpan(segment: ClipTimelineSegment): number {
  const span = segment.trimEnd - segment.trimStart;
  return Number.isFinite(span) && span > 0 ? span : 0;
}

function TimelinePlayhead({ x, muted }: { x: number; muted?: boolean }) {
  const tone = muted ? "bg-white/40" : "bg-white";
  return (
    <div
      className="pointer-events-none absolute inset-y-0 z-40 w-0 -translate-x-1/2"
      style={{ left: x }}
    >
      <div
        className={cn(
          "absolute top-0 left-1/2 h-3.5 w-2 -translate-x-1/2 rounded-b-sm",
          tone,
        )}
      />
      <div
        className={cn(
          "absolute bottom-0 top-3.5 left-1/2 w-0.5 -translate-x-1/2",
          tone,
        )}
      />
    </div>
  );
}

function formatSegmentSeconds(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return `${(Math.round(safe * 10) / 10).toFixed(1)}s`;
}

function armIgnoreNextClick(flag: { current: boolean }) {
  flag.current = true;
  window.setTimeout(() => {
    flag.current = false;
  }, 0);
}

function locatePlayback(
  segments: ClipTimelineSegment[],
  time: number,
): {
  index: number;
  sourceUrl: string;
  sourceTime: number;
  ended: boolean;
} | null {
  if (segments.length === 0) return null;
  const total = timelineDuration(segments);
  if (!(total > 0)) return null;
  const safe = Math.min(Math.max(time, 0), total);
  const hit = hitClipTimeline(segments, safe);
  if (hit.kind === "segment") {
    const segment = segments[hit.index];
    const range = segmentTimelineRange(segments, hit.index);
    return {
      index: hit.index,
      sourceUrl: segment.sourceUrl,
      sourceTime: segment.trimStart + (safe - range.start),
      ended: false,
    };
  }
  if (hit.afterIndex != null) {
    const segment = segments[hit.afterIndex];
    return {
      index: hit.afterIndex,
      sourceUrl: segment.sourceUrl,
      sourceTime: segment.trimStart,
      ended: false,
    };
  }
  if (hit.beforeIndex != null) {
    const segment = segments[hit.beforeIndex];
    return {
      index: hit.beforeIndex,
      sourceUrl: segment.sourceUrl,
      sourceTime: segment.trimEnd,
      ended: true,
    };
  }
  return null;
}

function trimsDiffer(
  a: ClipTimelineSegment[],
  b: ClipTimelineSegment[],
): boolean {
  if (a.length !== b.length) return true;
  return a.some(
    (segment, index) =>
      segment.trimStart !== b[index]?.trimStart ||
      segment.trimEnd !== b[index]?.trimEnd,
  );
}

function measureBoxes(row: HTMLElement): SegmentBox[] {
  return Array.from(row.querySelectorAll<HTMLElement>("[data-segment-id]")).map(
    (el) => ({
      left: el.offsetLeft,
      width: el.offsetWidth,
    }),
  );
}

function segmentIndexAtX(x: number, currentBoxes: SegmentBox[]): number | null {
  if (currentBoxes.length === 0) return null;
  for (let i = 0; i < currentBoxes.length; i++) {
    const box = currentBoxes[i];
    if (!box) continue;
    if (x >= box.left && x < box.left + box.width) return i;
  }
  const last = currentBoxes[currentBoxes.length - 1];
  if (last && x >= last.left + last.width) return currentBoxes.length - 1;
  return 0;
}

function sameSegmentOrder(
  a: ClipTimelineSegment[],
  b: ClipTimelineSegment[],
): boolean {
  return (
    a.length === b.length && a.every((item, index) => item.id === b[index]?.id)
  );
}

function boxesEqual(a: SegmentBox[], b: SegmentBox[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (box, index) =>
        box.left === b[index]?.left && box.width === b[index]?.width,
    )
  );
}

export const ClipTimelineNode = memo(function ClipTimelineNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const { updateNode, isReadOnly, startClipTimelinePick } = useFlowContext();
  const { setNodes, getNode } = useReactFlow();
  const t = useTranslations("flow");
  const defaultName = useTranslations("clipTimeline")("name");
  const nodeName = typeof data?.name === "string" ? data.name : undefined;
  const segments = readSegments(data?.segments);
  const committedPlayhead = readPlayhead(data?.playhead);
  const [localName, setLocalName] = useState(nodeName || defaultName);
  const [isEditingName, setIsEditingName] = useState(false);
  const [hidePreview, setHidePreview] = useState(false);
  const [trackedSelected, setTrackedSelected] = useState(!!selected);
  if (trackedSelected !== !!selected) {
    setTrackedSelected(!!selected);
    if (trackedSelected && !selected) setHidePreview(false);
  }
  const [previewSegments, setPreviewSegments] = useState<
    ClipTimelineSegment[] | null
  >(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [reorderVisual, setReorderVisual] = useState<ReorderVisual | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(
    null,
  );
  if (!selected && selectedSegmentId != null) {
    setSelectedSegmentId(null);
  }
  const [activeTrimIndex, setActiveTrimIndex] = useState<number | null>(null);
  const [ghostX, setGhostX] = useState<number | null>(null);
  const [boxes, setBoxes] = useState<SegmentBox[]>([]);
  const [trackWidth, setTrackWidth] = useState(0);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const zoomAnchorRef = useRef<{ time: number; offsetX: number } | null>(null);
  const [livePlayhead, setLivePlayhead] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [seekTarget, setSeekTarget] = useState<SeekTarget | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const trimDragRef = useRef<TrimDrag | null>(null);
  const trimJustEndedRef = useRef(false);
  const reorderDragRef = useRef<ReorderDrag | null>(null);
  const reorderJustEndedRef = useRef(false);
  const committedPlayheadRef = useRef(committedPlayhead);
  const lastLocalCommitRef = useRef(committedPlayhead);
  const livePlayheadRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);
  const isReadOnlyRef = useRef(isReadOnly);
  const advanceClipRef = useRef<() => void>(() => {});
  const queueSeekRef = useRef<(time: number, shouldPlay: boolean) => void>(
    () => {},
  );
  const commitPlayheadRef = useRef<(time: number) => void>(() => {});
  const awaitingSeekRef = useRef(false);
  const seekTokenRef = useRef(0);
  const seekTargetRef = useRef<SeekTarget | null>(null);
  const segmentsRef = useRef(segments);
  const seenSegmentsRef = useRef(segments);
  const {
    busy: exportBusy,
    downloadOriginals,
    downloadMerged,
    exportToCanvas,
  } = useClipTimelineExport({
    nodeId: id,
    getSegments: () => segmentsRef.current,
  });
  const boxesRef = useRef(boxes);
  const pressRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const displaySegments = previewSegments ?? segments;
  const filmstrips = useClipTimelineFilmstrips(displaySegments);
  const shownPlayhead = livePlayhead ?? committedPlayhead;
  const totalDuration = timelineDuration(displaySegments);
  const timelineZoomSafe = clipTimelineSafeZoom(timelineZoom, totalDuration);
  if (timelineZoom !== timelineZoomSafe) {
    setTimelineZoom(timelineZoomSafe);
  }
  const nodeWidth =
    typeof width === "number" && width > 0
      ? width
      : CLIP_TIMELINE_DEFAULT_WIDTH;
  const resolvedTrackWidth =
    trackWidth > 0
      ? trackWidth
      : Math.max(1, nodeWidth - CLIP_TIMELINE_TRACK_INSET_PX);
  const pxPerSecond = clipTimelinePxPerSecond(
    resolvedTrackWidth,
    timelineZoomSafe,
  );
  const contentWidth = clipTimelineContentWidth(
    resolvedTrackWidth,
    timelineZoomSafe,
    totalDuration,
    Math.max(0, displaySegments.length - 1) * CLIP_TIMELINE_SEGMENT_GAP_PX +
      CLIP_TIMELINE_ADD_SLOT_PX,
  );
  const showPlayer =
    !!selected && segments.length > 0 && !hidePreview && !isEditingName;
  const nodeHeight =
    height === CLIP_TIMELINE_LEGACY_HEIGHT
      ? CLIP_TIMELINE_DEFAULT_HEIGHT
      : typeof height === "number" && height > 0
        ? height
        : CLIP_TIMELINE_DEFAULT_HEIGHT;

  useLayoutEffect(() => {
    if (height !== CLIP_TIMELINE_LEGACY_HEIGHT) return;
    setNodes((current) =>
      current.map((node) =>
        node.id === id
          ? { ...node, height: CLIP_TIMELINE_DEFAULT_HEIGHT }
          : node,
      ),
    );
  }, [height, id, setNodes]);
  const displayName = isEditingName ? localName : nodeName || localName;
  const isEmpty = segments.length === 0;
  const canSplit =
    !isReadOnly &&
    activeTrimIndex == null &&
    canSplitClipTimeline(displaySegments, shownPlayhead);
  const rulerSpan =
    pxPerSecond > 0 && contentWidth > 0 ? contentWidth / pxPerSecond : 0;
  const rulerStep = resolveClipTimelineRulerStep(pxPerSecond || 64);
  const marks = clipTimelineRulerMarks(rulerSpan, pxPerSecond || 64);
  const segmentDurations = displaySegments.map((segment) => segmentSpan(segment));
  const solidX = clipTimelinePlayheadX(
    shownPlayhead,
    segmentDurations,
    pxPerSecond,
    CLIP_TIMELINE_SEGMENT_GAP_PX,
  );
  const selectedIndex = selectedSegmentId
    ? displaySegments.findIndex((segment) => segment.id === selectedSegmentId)
    : -1;
  const activeSelection = selectedIndex >= 0 ? selectedIndex : null;

  const setLive = (time: number | null) => {
    livePlayheadRef.current = time;
    setLivePlayhead(time);
  };

  const commitPlayhead = (time: number) => {
    if (isReadOnlyRef.current) return;
    const total = timelineDuration(segmentsRef.current);
    const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
    const next = Math.min(Math.max(time, 0), safeTotal);
    if (Math.abs(lastLocalCommitRef.current - next) < 0.001) return;
    committedPlayheadRef.current = next;
    lastLocalCommitRef.current = next;
    updateNode(id, { playhead: next });
  };

  const queueSeek = (time: number, shouldPlay: boolean) => {
    const located = locatePlayback(segmentsRef.current, time);
    if (!located) return;
    const target: SeekTarget = {
      token: ++seekTokenRef.current,
      index: located.index,
      sourceUrl: located.sourceUrl,
      sourceTime: located.sourceTime,
    };
    awaitingSeekRef.current = true;
    seekTargetRef.current = target;
    setSeekTarget(target);
    if (shouldPlay) {
      isPlayingRef.current = true;
      setIsPlaying(true);
    }
  };

  const commitSegments = (nextSegments: ClipTimelineSegment[]) => {
    if (isReadOnlyRef.current) return;
    const total = timelineDuration(nextSegments);
    const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
    const current = livePlayheadRef.current ?? committedPlayheadRef.current;
    const nextPlayhead = Math.min(Math.max(current, 0), safeTotal);
    const updates: { segments: ClipTimelineSegment[]; playhead?: number } = {
      segments: nextSegments,
    };
    if (Math.abs(nextPlayhead - committedPlayheadRef.current) >= 0.001) {
      updates.playhead = nextPlayhead;
      committedPlayheadRef.current = nextPlayhead;
      lastLocalCommitRef.current = nextPlayhead;
    }
    segmentsRef.current = nextSegments;
    setLive(null);
    updateNode(id, updates);
    queueSeek(nextPlayhead, isPlayingRef.current);
  };

  // 切割和排序写回前先记下当前 segments / playhead。不能先改 nodes 再拿当前节点当 prior。
  const commitTimelineEdit = (
    nextSegments: ClipTimelineSegment[],
    priorSegments: ClipTimelineSegment[],
    nextPlayhead?: number,
  ) => {
    if (isReadOnlyRef.current) return;
    if (sameSegmentOrder(nextSegments, priorSegments) && nextPlayhead == null)
      return;
    const priorPlayhead = committedPlayheadRef.current;
    const node = getNode(id);
    const updates: { segments: ClipTimelineSegment[]; playhead?: number } = {
      segments: nextSegments,
    };
    if (
      nextPlayhead != null &&
      Math.abs(nextPlayhead - priorPlayhead) >= 0.001
    ) {
      updates.playhead = nextPlayhead;
      committedPlayheadRef.current = nextPlayhead;
      lastLocalCommitRef.current = nextPlayhead;
    }
    segmentsRef.current = nextSegments;
    setLive(null);
    updateNode(
      id,
      updates,
      node
        ? {
            priorNodes: [
              {
                ...node,
                data: {
                  ...node.data,
                  segments: priorSegments,
                  playhead: priorPlayhead,
                },
              },
            ],
          }
        : undefined,
    );
    queueSeek(updates.playhead ?? priorPlayhead, isPlayingRef.current);
  };

  const handleStartPicking = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (isReadOnly) return;
    startClipTimelinePick?.(id);
  };

  const contentX = (clientX: number) => {
    const content = contentRef.current;
    if (!content) return 0;
    const rect = content.getBoundingClientRect();
    return clientXToLocalX(clientX, rect.left, rect.width, content.offsetWidth);
  };

  const handleTimelineMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    if (press && !press.moved) {
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (dx * dx + dy * dy >= REORDER_DRAG_THRESHOLD_PX ** 2) press.moved = true;
    }
    setGhostX(contentX(event.clientX));
  };

  const handleTimelinePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    pressRef.current = { x: event.clientX, y: event.clientY, moved: false };
  };

  const handleSplit = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (isReadOnlyRef.current || trimDragRef.current) return;
    const currentSegments = segmentsRef.current;
    const playhead = livePlayheadRef.current ?? committedPlayheadRef.current;
    if (!canSplitClipTimeline(currentSegments, playhead)) return;
    const next = splitClipTimeline(currentSegments, playhead);
    commitTimelineEdit(next, currentSegments, playhead);
  };

  const handleTimelineClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (pressRef.current?.moved) {
      pressRef.current = null;
      return;
    }
    pressRef.current = null;
    if (trimJustEndedRef.current) {
      trimJustEndedRef.current = false;
      return;
    }
    if (reorderJustEndedRef.current) {
      reorderJustEndedRef.current = false;
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest("[data-trim-handle]"))
      return;
    const time = clipTimelineTimeAtX(
      contentX(event.clientX),
      segmentsRef.current.map((segment) => segmentSpan(segment)),
      pxPerSecond,
      CLIP_TIMELINE_SEGMENT_GAP_PX,
    );
    const segmentEl =
      target instanceof Element ? target.closest("[data-segment-id]") : null;
    setSelectedSegmentId(segmentEl?.getAttribute("data-segment-id") ?? null);
    commitPlayhead(time);
    setLive(null);
    if (showPlayer) queueSeek(time, isPlayingRef.current);
  };

  const finishTrim = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = trimDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    trimDragRef.current = null;
    armIgnoreNextClick(trimJustEndedRef);
    setActiveTrimIndex(null);
    const next = drag.latest;
    setPreviewSegments(null);
    if (trimsDiffer(drag.baseSegments, next)) commitSegments(next);
  };

  const handleTrimPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    index: number,
    edge: "start" | "end",
  ) => {
    if (isReadOnlyRef.current) return;
    event.stopPropagation();
    event.preventDefault();
    const segment = displaySegments[index];
    if (!segment || !(segmentSpan(segment) > 0)) return;
    const segmentEl = event.currentTarget.closest("[data-segment-id]");
    const segmentWidth =
      segmentEl instanceof HTMLElement ? segmentEl.offsetWidth : 0;
    if (!(segmentWidth > 0)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    trimDragRef.current = {
      pointerId: event.pointerId,
      index,
      edge,
      segment,
      originX: event.clientX,
      width: segmentWidth,
      baseSegments: displaySegments,
      latest: displaySegments,
    };
    setActiveTrimIndex(index);
  };

  const finishReorder = (clientX: number, pointerId: number) => {
    const drag = reorderDragRef.current;
    if (!drag || pointerId !== drag.pointerId) return;
    reorderDragRef.current = null;
    setReorderVisual(null);
    if (!drag.dragging) return;
    armIgnoreNextClick(reorderJustEndedRef);
    const toIndex = segmentIndexAtX(contentX(clientX), boxesRef.current);
    if (toIndex == null || toIndex === drag.fromIndex) return;
    commitTimelineEdit(
      moveClipTimelineSegment(drag.baseSegments, drag.fromIndex, toIndex),
      drag.baseSegments,
    );
  };

  const handleSegmentPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    index: number,
  ) => {
    if (isReadOnlyRef.current || event.button !== 0) return;
    if (trimDragRef.current) return;
    const target = event.target;
    if (target instanceof Element && target.closest("[data-trim-handle]"))
      return;
    const segmentEl = event.currentTarget;
    reorderDragRef.current = {
      pointerId: event.pointerId,
      fromIndex: index,
      originX: event.clientX,
      originY: event.clientY,
      dragging: false,
      baseSegments: segmentsRef.current,
      segmentEl,
    };
    const onMove = (moveEvent: PointerEvent) => {
      const drag = reorderDragRef.current;
      if (!drag || moveEvent.pointerId !== drag.pointerId) return;
      const dx = moveEvent.clientX - drag.originX;
      const dy = moveEvent.clientY - drag.originY;
      if (!drag.dragging) {
        if (dx * dx + dy * dy < REORDER_DRAG_THRESHOLD_PX ** 2) return;
        drag.dragging = true;
      }
      const row = rowRef.current;
      const rowRect = row?.getBoundingClientRect();
      const scale =
        row && rowRect && row.offsetWidth > 0
          ? rowRect.width / row.offsetWidth
          : 1;
      setReorderVisual({
        fromIndex: drag.fromIndex,
        left: drag.segmentEl.offsetLeft,
        width: drag.segmentEl.offsetWidth,
        dx: scale > 0 ? dx / scale : dx,
      });
    };
    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      finishReorder(upEvent.clientX, upEvent.pointerId);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleTrimPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = trimDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const span = segmentSpan(drag.segment);
    const delta = ((event.clientX - drag.originX) / drag.width) * span;
    const trimmed =
      drag.edge === "start"
        ? clampClipTimelineTrim(
            drag.segment,
            drag.segment.trimStart + delta,
            drag.segment.trimEnd,
          )
        : clampClipTimelineTrim(
            drag.segment,
            drag.segment.trimStart,
            drag.segment.trimEnd + delta,
          );
    const next = drag.baseSegments.map((item, index) =>
      index === drag.index
        ? { ...item, trimStart: trimmed.trimStart, trimEnd: trimmed.trimEnd }
        : item,
    );
    drag.latest = next;
    setPreviewSegments(next);
  };

  const closePlayer = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    isPlayingRef.current = false;
    setIsPlaying(false);
    videoRef.current?.pause();
    // 只改选中。和 updateNode 写在同一次点击里时，React Flow 会用替换把整颗节点换回旧数据。
    const pending = livePlayheadRef.current;
    setNodes((current) =>
      current.map((node) =>
        node.id === id ? { ...node, selected: false } : node,
      ),
    );
    if (pending == null) return;
    requestAnimationFrame(() => {
      commitPlayhead(pending);
    });
  };

  const togglePlay = () => {
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      videoRef.current?.pause();
      const pending = livePlayheadRef.current;
      if (pending != null) commitPlayhead(pending);
      return;
    }
    const total = timelineDuration(segmentsRef.current);
    const current = livePlayheadRef.current ?? committedPlayheadRef.current;
    const startAt =
      total > 0 && current >= total - PLAYHEAD_RESTART_EPSILON_SEC
        ? 0
        : current;
    if (startAt !== current) commitPlayhead(startAt);
    setLive(startAt);
    queueSeek(startAt, true);
    const video = videoRef.current;
    if (!video) return;
    const located = locatePlayback(segmentsRef.current, startAt);
    if (located && video.readyState >= 1) {
      try {
        video.currentTime = Math.max(0, located.sourceTime);
      } catch {
        // metadata 未就绪时交给 loadedmetadata
      }
    }
    void video.play().catch(() => {
      isPlayingRef.current = false;
      setIsPlaying(false);
    });
  };

  const advanceClip = () => {
    if (awaitingSeekRef.current) return;
    const target = seekTargetRef.current;
    const currentSegments = segmentsRef.current;
    if (!target) return;
    const nextIndex = target.index + 1;
    if (nextIndex >= currentSegments.length) {
      const end = timelineDuration(currentSegments);
      isPlayingRef.current = false;
      setIsPlaying(false);
      videoRef.current?.pause();
      setLive(end);
      commitPlayhead(end);
      return;
    }
    const next = currentSegments[nextIndex];
    const range = segmentTimelineRange(currentSegments, nextIndex);
    const nextTarget: SeekTarget = {
      token: ++seekTokenRef.current,
      index: nextIndex,
      sourceUrl: next.sourceUrl,
      sourceTime: next.trimStart,
    };
    awaitingSeekRef.current = true;
    seekTargetRef.current = nextTarget;
    setSeekTarget(nextTarget);
    setLive(range.start);
  };

  useLayoutEffect(() => {
    const previousSegments = seenSegmentsRef.current;
    seenSegmentsRef.current = segments;
    segmentsRef.current = displaySegments;
    boxesRef.current = boxes;
    committedPlayheadRef.current = committedPlayhead;
    isReadOnlyRef.current = isReadOnly;
    seekTargetRef.current = seekTarget;
    advanceClipRef.current = advanceClip;
    queueSeekRef.current = queueSeek;
    commitPlayheadRef.current = commitPlayhead;
    const adoptPlayhead = shouldAdoptPlayheadAfterClipDelete({
      previousSegmentCount: previousSegments.length,
      nextSegmentCount: segments.length,
      livePlayhead: livePlayheadRef.current,
      previousSavedPlayhead: lastLocalCommitRef.current,
      nextPlayhead: committedPlayhead,
    });
    if (adoptPlayhead) {
      livePlayheadRef.current = null;
      isPlayingRef.current = false;
      videoRef.current?.pause();
      queueMicrotask(() => {
        setIsPlaying(false);
        setLivePlayhead(null);
        queueSeekRef.current(committedPlayhead, false);
      });
      setClipTimelineShownPlayhead(id, committedPlayhead);
    } else {
      isPlayingRef.current = isPlaying;
      setClipTimelineShownPlayhead(id, shownPlayhead);
    }
    return () => clearClipTimelineShownPlayhead(id);
  });

  useEffect(() => {
    if (isEditingName) return;
    queueMicrotask(() => {
      setLocalName(nodeName || defaultName);
    });
  }, [defaultName, nodeName, isEditingName]);

  useEffect(() => {
    if (Math.abs(lastLocalCommitRef.current - committedPlayhead) < 0.001)
      return;
    lastLocalCommitRef.current = committedPlayhead;
    isPlayingRef.current = false;
    livePlayheadRef.current = null;
    videoRef.current?.pause();
    queueMicrotask(() => {
      setIsPlaying(false);
      setLivePlayhead(null);
      queueSeek(committedPlayhead, false);
    });
  }, [committedPlayhead]);

  useEffect(() => {
    if (selected) return;
    isPlayingRef.current = false;
    videoRef.current?.pause();
    const pending = livePlayheadRef.current;
    if (pending != null) commitPlayheadRef.current(pending);
    livePlayheadRef.current = null;
    queueMicrotask(() => {
      setIsPlaying(false);
      setLivePlayhead(null);
    });
  }, [selected]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || isEmpty) return;
    const measureTrack = () => {
      const cardWidth = cardRef.current?.clientWidth ?? 0;
      const next =
        scroll.clientWidth > 0
          ? scroll.clientWidth
          : Math.max(0, cardWidth - CLIP_TIMELINE_TRACK_INSET_PX);
      if (!(next > 0)) return;
      setTrackWidth((prev) => (prev === next ? prev : next));
    };
    measureTrack();
    const observer = new ResizeObserver(measureTrack);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [isEmpty]);

  useEffect(() => {
    const card = cardRef.current;
    const scroll = scrollRef.current;
    if (!card || !scroll || !selected || isEmpty) return;
    const onWheel = (event: WheelEvent) => {
      if (!(totalDuration > 0)) return;
      const action = clipTimelineWheelAction(event);
      event.preventDefault();
      event.stopPropagation();
      if (action.type === "pan") {
        scroll.scrollLeft = clipTimelineScrollLeft(
          scroll.scrollLeft,
          action.delta,
          scroll.scrollWidth - scroll.clientWidth,
        );
        return;
      }
      const px = clipTimelinePxPerSecond(scroll.clientWidth, timelineZoom);
      const playheadTime =
        livePlayheadRef.current ?? committedPlayheadRef.current;
      const playheadX = clipTimelinePlayheadX(
        playheadTime,
        segmentsRef.current.map((segment) => segmentSpan(segment)),
        px,
        CLIP_TIMELINE_SEGMENT_GAP_PX,
      );
      zoomAnchorRef.current = {
        time: playheadTime,
        offsetX: playheadX - scroll.scrollLeft,
      };
      setTimelineZoom((current) =>
        clipTimelineSafeZoom(
          nextClipTimelineZoom(current, action.deltaY),
          totalDuration,
        ),
      );
    };
    card.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => card.removeEventListener("wheel", onWheel, { capture: true });
  }, [isEmpty, selected, timelineZoom, totalDuration]);

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const scroll = scrollRef.current;
    if (!anchor || !scroll || !(contentWidth > 0)) return;
    zoomAnchorRef.current = null;
    const playheadX = clipTimelinePlayheadX(
      anchor.time,
      displaySegments.map((segment) => segmentSpan(segment)),
      pxPerSecond,
      CLIP_TIMELINE_SEGMENT_GAP_PX,
    );
    const maxScroll = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    scroll.scrollLeft = Math.min(Math.max(0, playheadX - anchor.offsetX), maxScroll);
  }, [contentWidth, displaySegments, pxPerSecond, timelineZoom]);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || isEmpty) return;
    const measure = () => {
      const next = measureBoxes(row);
      setBoxes((prev) => (boxesEqual(prev, next) ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [isEmpty, displaySegments, trackWidth, contentWidth, activeTrimIndex, pxPerSecond]);

  useEffect(() => {
    if (!showPlayer) return;
    queueSeek(lastLocalCommitRef.current, false);
  }, [showPlayer]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !seekTarget || video.readyState < 1) return;
    let cancelled = false;
    awaitingSeekRef.current = true;
    const target = Math.max(0, seekTarget.sourceTime);
    const done = () => {
      if (cancelled) return;
      if (Math.abs(video.currentTime - target) > 0.25) return;
      awaitingSeekRef.current = false;
      if (isPlayingRef.current) {
        void video.play().catch(() => {
          isPlayingRef.current = false;
          setIsPlaying(false);
        });
      } else {
        video.pause();
      }
    };
    if (Math.abs(video.currentTime - target) <= PLAYHEAD_END_EPSILON_SEC) {
      done();
      return;
    }
    const onSeeked = () => done();
    video.addEventListener("seeked", onSeeked, { once: true });
    try {
      video.currentTime = target;
    } catch {
      video.removeEventListener("seeked", onSeeked);
      done();
    }
    return () => {
      cancelled = true;
      video.removeEventListener("seeked", onSeeked);
    };
  }, [seekTarget]);

  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let active = true;
    const tick = () => {
      if (!active || !isPlayingRef.current) return;
      const video = videoRef.current;
      const target = seekTargetRef.current;
      const currentSegments = segmentsRef.current;
      if (!video || !target || awaitingSeekRef.current || video.seeking) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const segment = currentSegments[target.index];
      if (!segment) {
        frame = requestAnimationFrame(tick);
        return;
      }
      if (video.currentTime + PLAYHEAD_END_EPSILON_SEC < segment.trimStart) {
        // 元数据还没到时继续等。已经能 seek 仍停在入点前，说明裁切越过了当前帧。
        if (video.readyState < 1) {
          frame = requestAnimationFrame(tick);
          return;
        }
        const composition =
          livePlayheadRef.current ?? committedPlayheadRef.current;
        queueSeekRef.current(composition, isPlayingRef.current);
        if (!awaitingSeekRef.current) {
          try {
            video.currentTime = segment.trimStart;
          } catch {
            // 定位失败时下一帧再试
          }
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      const range = segmentTimelineRange(currentSegments, target.index);
      if (
        video.ended ||
        video.currentTime >= segment.trimEnd - PLAYHEAD_END_EPSILON_SEC
      ) {
        advanceClipRef.current();
        frame = requestAnimationFrame(tick);
        return;
      }
      const offset = Math.max(0, video.currentTime - segment.trimStart);
      setLive(Math.min(range.start + offset, range.end));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [isPlaying]);

  const applyLoadedMetadata = () => {
    const video = videoRef.current;
    const target = seekTargetRef.current;
    if (!video || !target) return;
    const time = Math.max(0, target.sourceTime);
    const finish = () => {
      if (Math.abs(video.currentTime - time) > 0.25) return;
      awaitingSeekRef.current = false;
      if (!isPlayingRef.current) return;
      void video.play().catch(() => {
        isPlayingRef.current = false;
        setIsPlaying(false);
      });
    };
    if (Math.abs(video.currentTime - time) <= PLAYHEAD_END_EPSILON_SEC) {
      finish();
      return;
    }
    video.addEventListener("seeked", finish, { once: true });
    try {
      video.currentTime = time;
    } catch {
      video.removeEventListener("seeked", finish);
      finish();
    }
  };

  return (
    <div
      className="relative"
      style={{
        width: nodeWidth,
        height: nodeHeight,
        ["--clip-player-height" as string]: `${Math.round((nodeWidth * 9) / 16)}px`,
      }}
    >
      {showPlayer ? (
        <div className="nopan nowheel absolute bottom-full left-0 z-30 mb-3 aspect-video w-full cursor-grab overflow-hidden rounded-xl bg-black shadow-lg active:cursor-grabbing">
          <video
            ref={videoRef}
            className="h-full w-full object-contain"
            src={seekTarget?.sourceUrl}
            playsInline
            preload="auto"
            onLoadedMetadata={applyLoadedMetadata}
            onEnded={() => advanceClipRef.current()}
          />
          <button
            type="button"
            className="nodrag nopan absolute right-2 top-2 z-10 flex size-8 items-center justify-center rounded-full bg-black/50 text-white"
            aria-label={t("close")}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={closePlayer}
          >
            <X className="size-4" />
          </button>
          <div
            className="absolute bottom-2 left-2 z-10 flex items-center gap-2"
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="nodrag nopan flex size-8 items-center justify-center rounded-full bg-black/50 text-white"
              aria-label={isPlaying ? t("pause") : t("play")}
              onClick={togglePlay}
            >
              {isPlaying ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4" />
              )}
            </button>
            <span className="text-xs tabular-nums text-white drop-shadow-sm">
              {formatTimelineClock(shownPlayhead)} /{" "}
              {formatTimelineClock(totalDuration)}
            </span>
          </div>
        </div>
      ) : null}

      <NodeTitleBar
        selected={!!selected}
        displayName={displayName}
        localName={localName}
        placeholder={defaultName}
        readOnly={!!isReadOnly}
        style={{
          zIndex: 40,
          ...(showPlayer
            ? {
                bottom:
                  "calc(100% + 0.75rem + var(--clip-player-height) + 0.5rem)",
                marginBottom: 0,
              }
            : null),
        }}
        autoFocus={hidePreview && !!selected && !isReadOnly}
        onPointerDownCapture={() => setHidePreview(true)}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(val) => {
          const next = val.trim() || defaultName;
          setLocalName(next);
          setIsEditingName(false);
          updateNode(id, { name: next });
        }}
        onBlurEnd={() => setIsEditingName(false)}
      />

      {!isEmpty && selected ? (
        <div className="nodrag nopan absolute right-full bottom-2 z-30 mr-2 flex flex-col gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={cn(
              "nodrag nopan size-8 rounded-md",
              CLIP_TIMELINE_TOOL_BUTTON_CLASS,
            )}
            aria-label={t("clip.cut")}
            disabled={!canSplit}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={handleSplit}
          >
            <Scissors className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className={cn(
                  "nodrag nopan size-8 rounded-md",
                  CLIP_TIMELINE_TOOL_BUTTON_CLASS,
                )}
                aria-label={t("clip.download")}
                disabled={!!isReadOnly || exportBusy}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <Download className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-56"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <DropdownMenuItem
                disabled={exportBusy}
                onSelect={downloadOriginals}
              >
                {t("clip.downloadRaw")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={exportBusy}
                onSelect={downloadMerged}
              >
                {t("clip.downloadMerged")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={exportBusy}
                onSelect={exportToCanvas}
              >
                {t("clip.exportCanvas")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
      <Card
        ref={cardRef}
        onPointerDown={() => {
          if (hidePreview) setHidePreview(false);
        }}
        className={cn(
          "node-surface nopan nowheel prevent-zoom relative h-full w-full overflow-hidden rounded-xl border bg-card px-2 transition-shadow",
          isEmpty ? "py-2" : "py-0",
          selected ? "border-white/40 shadow-lg" : "border-white/20",
        )}
      >
        {isEmpty ? (
          <div className="flex h-full flex-col gap-1">
            <div className="flex justify-between text-xs text-muted-foreground">
              {EMPTY_RULER_MARKS.map((mark) => (
                <span key={mark}>{mark}</span>
              ))}
            </div>
            <div className="relative h-12">
              <div className="h-full rounded-md bg-muted" />
              <div className="absolute inset-0 flex items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="nodrag nopan size-8"
                  aria-label={t("clip.addVideo")}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={handleStartPicking}
                >
                  +
                </Button>
                <p className="text-xs text-muted-foreground">
                  {t("clip.tapPlus")}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full min-h-0 w-full flex-col">
            <div
              ref={scrollRef}
              className="scrollbar-hide nopan nowheel prevent-zoom w-full min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
              onPointerDown={handleTimelinePointerDown}
              onMouseMove={handleTimelineMouseMove}
              onMouseLeave={() => setGhostX(null)}
              onClick={handleTimelineClick}
            >
              <div
                ref={contentRef}
                className="relative flex h-full min-w-full flex-col"
                style={contentWidth > 0 ? { width: contentWidth } : undefined}
              >
                <div
                  className="relative z-30 h-7 shrink-0 cursor-grab text-xs leading-none text-white/35 active:cursor-grabbing"
                  style={{ width: contentWidth > 0 ? contentWidth : "100%" }}
                >
                  {clipTimelineMinorMarks(rulerSpan, rulerStep, marks).map(
                    (time) => (
                      <span
                        key={`minor-${time}`}
                        aria-hidden
                        className="absolute top-0 h-1 w-px bg-white/25"
                        style={{ left: time * pxPerSecond }}
                      />
                    ),
                  )}
                  {marks.map((mark) => {
                    const x = Math.max(0, mark) * pxPerSecond;
                    const labelPastEnd =
                      contentWidth > 0 && x + 44 > contentWidth;
                    return (
                      <span key={mark}>
                        <span
                          aria-hidden
                          className="absolute top-0 h-3 w-px bg-white/40"
                          style={{ left: x }}
                        />
                        <span
                          className="absolute top-2 whitespace-nowrap"
                          style={{
                            left: labelPastEnd ? Math.max(0, x - 40) : x + 6,
                          }}
                        >
                          {formatClipTimelineRulerLabel(mark, rulerStep)}
                        </span>
                      </span>
                    );
                  })}
                </div>
                <div
                  ref={rowRef}
                  className="nodrag nopan relative flex h-12 w-full items-center gap-0.5"
                >
                  {displaySegments.map((segment, index) => {
                    const span = segmentSpan(segment);
                    const share =
                      pxPerSecond > 0 && span > 0 ? span * pxPerSecond : undefined;
                    const armed =
                      hoveredIndex === index || activeTrimIndex === index;
                    const segmentSelected = !!selected && activeSelection === index;
                    const reordering = reorderVisual?.fromIndex === index;
                    return (
                      <div
                        key={segment.id}
                        data-segment-id={segment.id}
                        className={cn(
                          "nodrag nopan relative h-full min-w-0 shrink-0 touch-none overflow-hidden rounded-md bg-muted-foreground/30",
                          reordering
                            ? "z-10 cursor-grabbing border-2 border-dashed border-white"
                            : "cursor-default",
                          !reordering &&
                            (armed || segmentSelected) &&
                            "border-2 border-white",
                          !reordering && segmentSelected && "ring-2 ring-amber-400",
                        )}
                        style={
                          share != null
                            ? {
                                width: share,
                                minWidth: share,
                                flexGrow: 0,
                                flexShrink: 0,
                              }
                            : { flexGrow: span, flexBasis: 0 }
                        }
                        onPointerDown={(event) =>
                          handleSegmentPointerDown(event, index)
                        }
                        onMouseEnter={() => setHoveredIndex(index)}
                        onMouseLeave={() =>
                          setHoveredIndex((current) =>
                            current === index ? null : current,
                          )
                        }
                      >
                        {armed && !reordering ? (
                          <span className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-black/80 px-1.5 py-0.5 text-xs tabular-nums text-white">
                            {formatSegmentSeconds(span)}
                          </span>
                        ) : null}
                        {reordering ? (
                          <div
                            aria-hidden
                            className="pointer-events-none absolute inset-0 z-10 bg-neutral-800"
                            style={{
                              backgroundImage:
                                "repeating-linear-gradient(-45deg, rgba(255,255,255,0.14) 0 8px, transparent 8px 16px)",
                            }}
                          />
                        ) : (
                        <div className="pointer-events-none absolute inset-0 flex">
                          {tileClipTimelineFilmstripFrames(
                            selectClipTimelineFilmstripFrames(
                              filmstrips.get(
                                clipTimelineFilmstripCacheKey(
                                  segment.sourceUrl,
                                  segment.sourceDuration,
                                ),
                              ) ?? [],
                              segment.trimStart,
                              segment.trimEnd,
                            ),
                            Math.max(
                              1,
                              Math.round((share ?? 0) / CLIP_TIMELINE_FRAME_PX),
                            ),
                          ).map((frame, frameIndex) => (
                            <img
                              key={`${segment.id}-${frameIndex}`}
                              src={frame.dataUrl}
                              alt=""
                              draggable={false}
                              className="h-full min-w-0 flex-1 object-cover"
                            />
                          ))}
                        </div>
                        )}
                        {armed && !reordering ? (
                          <>
                            <div
                              data-trim-handle="start"
                              className="nodrag nopan absolute inset-y-0 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize items-center justify-center"
                              style={{ left: 5 }}
                              onPointerDown={(event) =>
                                handleTrimPointerDown(event, index, "start")
                              }
                              onPointerMove={handleTrimPointerMove}
                              onPointerUp={finishTrim}
                              onLostPointerCapture={finishTrim}
                            >
                              <span className="pointer-events-none h-8 w-0.5 rounded-full bg-white" />
                            </div>
                            <div
                              data-trim-handle="end"
                              className="nodrag nopan absolute inset-y-0 z-10 flex w-4 translate-x-1/2 cursor-ew-resize items-center justify-center"
                              style={{ right: 5 }}
                              onPointerDown={(event) =>
                                handleTrimPointerDown(event, index, "end")
                              }
                              onPointerMove={handleTrimPointerMove}
                              onPointerUp={finishTrim}
                              onLostPointerCapture={finishTrim}
                            >
                              <span className="pointer-events-none h-8 w-0.5 rounded-full bg-white" />
                            </div>
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className={cn(
                      "nodrag nopan ml-1 size-8 shrink-0 rounded-md",
                      CLIP_TIMELINE_TOOL_BUTTON_CLASS,
                    )}
                    aria-label={t("clip.addVideo")}
                    disabled={!!isReadOnly}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleStartPicking(event);
                    }}
                  >
                    +
                  </Button>
                  {reorderVisual && displaySegments[reorderVisual.fromIndex] ? (
                    <div
                      className="pointer-events-none absolute top-0 z-30 h-full overflow-hidden rounded-md border-2 border-white bg-black shadow-lg"
                      style={{
                        left: reorderVisual.left + reorderVisual.dx,
                        width: reorderVisual.width,
                      }}
                    >
                      <div className="absolute inset-0 flex">
                        {tileClipTimelineFilmstripFrames(
                          selectClipTimelineFilmstripFrames(
                            filmstrips.get(
                              clipTimelineFilmstripCacheKey(
                                displaySegments[reorderVisual.fromIndex].sourceUrl,
                                displaySegments[reorderVisual.fromIndex]
                                  .sourceDuration,
                              ),
                            ) ?? [],
                            displaySegments[reorderVisual.fromIndex].trimStart,
                            displaySegments[reorderVisual.fromIndex].trimEnd,
                          ),
                          Math.max(
                            1,
                            Math.round(
                              reorderVisual.width / CLIP_TIMELINE_FRAME_PX,
                            ),
                          ),
                        ).map((frame, frameIndex) => (
                          <img
                            key={`reorder-${frameIndex}`}
                            src={frame.dataUrl}
                            alt=""
                            draggable={false}
                            className="h-full min-w-0 flex-1 object-cover"
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
                {selected && ghostX != null ? (
                  <TimelinePlayhead x={ghostX} muted />
                ) : null}
                {selected ? <TimelinePlayhead x={solidX} /> : null}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
});
