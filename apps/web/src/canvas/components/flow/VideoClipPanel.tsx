"use client";

import { useTranslations } from "next-intl";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type PointerEvent,
} from "react";
import { useStore } from "@xyflow/react";
import { Check, X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { resolveCanvasNodeFollowStyle } from "@canvas/lib/flow/canvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import { cn } from "@canvas/lib/utils";
import {
  clampVideoClipRange,
  clientXToVideoTime,
  formatVideoClipSelectionDuration,
  isVideoClipFilmstripScrollable,
  resolveVideoClipFilmstripFollowTime,
  resolveVideoClipHandleInsets,
  resolveVideoClipFilmstripLayout,
  resolveVideoClipFilmstripScrollLeftToCenterTime,
  resolveVideoClipFilmstripWheelDelta,
} from "@canvas/lib/flow/videoClip";

export type VideoClipPanelProps = {
  open: boolean;
  duration: number;
  range: { start: number; end: number };
  playhead: number;
  isSubmitting: boolean;
  confirmDisabled: boolean;
  filmstrip: Array<{ time: number; dataUrl: string }>;
  onRangeChange: (start: number, end: number) => void;
  onPlayheadChange: (time: number) => void;
  onTogglePlay: () => void;
  onSubmit: () => void;
  onClose: () => void;
};

type ClipDragMode = "start" | "end" | "range" | "playhead";

const HANDLE_HIT_PX = 10;
const EDGE_SCROLL_PAD_PX = 32;
/** 入点贴在 0、出点贴在片尾时，视为拉到胶片条头/尾。 */
const SELECTION_EDGE_EPSILON_SEC = 0.001;
/**
 * 竖条中心距选区外缘：2px 边框 + 4px 空隙 + 1px 半宽。
 * 未贴胶片条头尾时在选区外侧，贴住头或尾时收到内侧，间距相同。
 */
const HANDLE_INSET_PX = 7;

function ClipHandle({
  label,
  percent,
  insetPx,
  side,
  duration,
  value,
  onPointerDown,
}: {
  label: string;
  percent: number;
  insetPx: number;
  side: "start" | "end";
  duration: number;
  value: number;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
}) {
  const centerShift = side === "start" ? insetPx : -insetPx;
  return (
    <div
      role="slider"
      aria-label={label}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={value}
      className="absolute inset-y-0 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize items-center justify-center"
      style={{ left: `calc(${percent}% + ${centerShift}px)` }}
      onPointerDown={onPointerDown}
    >
      <span className="pointer-events-none h-8 w-0.5 rounded-full bg-white" />
    </div>
  );
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function timeToPercent(time: number, duration: number): number {
  if (!(duration > 0) || !Number.isFinite(time)) return 0;
  return Math.min(100, Math.max(0, (time / duration) * 100));
}

function resolveClipTrackHit(
  clientX: number,
  trackLeft: number,
  trackWidth: number,
  duration: number,
  range: { start: number; end: number },
): ClipDragMode {
  if (!(duration > 0) || !(trackWidth > 0)) return "playhead";
  const startX = trackLeft + (range.start / duration) * trackWidth;
  const endX = trackLeft + (range.end / duration) * trackWidth;
  const distStart = Math.abs(clientX - startX);
  const distEnd = Math.abs(clientX - endX);
  if (distStart <= HANDLE_HIT_PX && distStart <= distEnd) return "start";
  if (distEnd <= HANDLE_HIT_PX) return "end";
  const time = clientXToVideoTime(clientX, trackLeft, trackWidth, duration);
  if (time >= range.start && time <= range.end) return "range";
  return "playhead";
}

export function VideoClipPanel({
  open,
  duration,
  range,
  playhead,
  isSubmitting,
  confirmDisabled,
  filmstrip,
  onRangeChange,
  onPlayheadChange,
  onTogglePlay,
  onSubmit,
  onClose,
}: VideoClipPanelProps) {
  const t = useTranslations("flow");
  const zoom = useStore((s) => s.transform[2] || 1);
  const followStyle = resolveCanvasNodeFollowStyle(zoom);
  const trackRef = useRef<HTMLDivElement>(null);
  const filmstripRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: ClipDragMode;
    start: number;
    end: number;
    originTime: number;
    lastStart: number;
    pointerId: number;
  } | null>(null);
  const layout = useMemo(
    () => resolveVideoClipFilmstripLayout(duration),
    [duration],
  );
  const canScrollFilmstrip = isVideoClipFilmstripScrollable(layout);
  const didCenterOnOpenRef = useRef(false);

  const canConfirm = !confirmDisabled && !isSubmitting;

  useLayoutEffect(() => {
    if (!open) {
      didCenterOnOpenRef.current = false;
      return;
    }
    if (didCenterOnOpenRef.current) return;
    const viewport = trackRef.current;
    if (!viewport) return;
    didCenterOnOpenRef.current = true;
    viewport.scrollLeft = resolveVideoClipFilmstripScrollLeftToCenterTime({
      time: (range.start + range.end) / 2,
      duration,
      contentWidthPx: layout.contentWidthPx,
      viewportWidthPx: layout.viewportWidthPx,
    });
  }, [
    duration,
    layout.contentWidthPx,
    layout.viewportWidthPx,
    open,
    range.end,
    range.start,
  ]);

  useEffect(() => {
    if (!open || !canScrollFilmstrip) return;
    const viewport = trackRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      const delta = resolveVideoClipFilmstripWheelDelta(event.deltaX, event.deltaY);
      if (delta === 0) return;
      event.preventDefault();
      event.stopPropagation();
      viewport.scrollLeft += delta;
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [canScrollFilmstrip, open]);

  const getFilmstripRect = useCallback(() => {
    return filmstripRef.current?.getBoundingClientRect() ?? null;
  }, []);

  const scrollTimeIntoView = useCallback(
    (time: number) => {
      const viewport = trackRef.current;
      const inner = filmstripRef.current;
      if (!viewport || !inner || !(duration > 0)) return;
      const x = (time / duration) * inner.offsetWidth;
      const left = viewport.scrollLeft;
      const right = left + viewport.clientWidth;
      if (x < left + EDGE_SCROLL_PAD_PX) {
        viewport.scrollLeft = Math.max(0, x - EDGE_SCROLL_PAD_PX);
      } else if (x > right - EDGE_SCROLL_PAD_PX) {
        viewport.scrollLeft = x + EDGE_SCROLL_PAD_PX - viewport.clientWidth;
      }
    },
    [duration],
  );

  useEffect(() => {
    if (!open) return;
    const viewport = trackRef.current;
    const inner = filmstripRef.current;
    if (!viewport || !inner || !(duration > 0)) return;
    const x = (playhead / duration) * inner.offsetWidth;
    const left = viewport.scrollLeft;
    const right = left + viewport.clientWidth;
    const nearViewport =
      x >= left - EDGE_SCROLL_PAD_PX && x <= right + EDGE_SCROLL_PAD_PX;
    if (!nearViewport) return;
    scrollTimeIntoView(playhead);
  }, [duration, open, playhead, scrollTimeIntoView]);

  const applyPointer = useCallback(
    (clientX: number) => {
      const drag = dragRef.current;
      const rect = getFilmstripRect();
      if (!drag || !rect) return;
      const time = clientXToVideoTime(clientX, rect.left, rect.width, duration);
      if (drag.mode === "start") {
        const next = clampVideoClipRange(duration, time, drag.end);
        onRangeChange(next.start, next.end);
        onPlayheadChange(next.start);
        scrollTimeIntoView(next.start);
        return;
      }
      if (drag.mode === "end") {
        const next = clampVideoClipRange(duration, drag.start, time);
        onRangeChange(next.start, next.end);
        scrollTimeIntoView(next.end);
        return;
      }
      if (drag.mode === "range") {
        const length = drag.end - drag.start;
        const delta = time - drag.originTime;
        const maxStart = Math.max(0, duration - length);
        const nextStart = Math.min(Math.max(0, drag.start + delta), maxStart);
        const next = clampVideoClipRange(duration, nextStart, nextStart + length);
        onRangeChange(next.start, next.end);
        onPlayheadChange(next.start);
        scrollTimeIntoView(
          resolveVideoClipFilmstripFollowTime({
            mode: "range",
            start: next.start,
            end: next.end,
            previousStart: drag.lastStart,
          }),
        );
        drag.lastStart = next.start;
        return;
      }
      onPlayheadChange(time);
      scrollTimeIntoView(time);
    },
    [
      duration,
      getFilmstripRect,
      onPlayheadChange,
      onRangeChange,
      scrollTimeIntoView,
    ],
  );

  const beginDrag = useCallback(
    (event: PointerEvent, mode: ClipDragMode) => {
      event.stopPropagation();
      if (event.button !== 0 || isSubmitting) return;
      const track = trackRef.current;
      const rect = getFilmstripRect();
      if (!track || !rect) return;
      dragRef.current = {
        mode,
        start: range.start,
        end: range.end,
        originTime: clientXToVideoTime(
          event.clientX,
          rect.left,
          rect.width,
          duration,
        ),
        lastStart: range.start,
        pointerId: event.pointerId,
      };
      track.setPointerCapture(event.pointerId);
      applyPointer(event.clientX);
    },
    [applyPointer, duration, getFilmstripRect, isSubmitting, range.end, range.start],
  );

  const onTrackPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      event.stopPropagation();
      const rect = getFilmstripRect();
      if (!rect) return;
      const mode = resolveClipTrackHit(
        event.clientX,
        rect.left,
        rect.width,
        duration,
        range,
      );
      beginDrag(event, mode);
    },
    [beginDrag, duration, getFilmstripRect, range],
  );

  const clearDrag = useCallback((pointerId?: number) => {
    dragRef.current = null;
    const track = trackRef.current;
    if (
      track &&
      typeof pointerId === "number" &&
      track.hasPointerCapture(pointerId)
    ) {
      track.releasePointerCapture(pointerId);
    }
  }, []);

  const onTrackPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      if (event.buttons === 0) {
        clearDrag(event.pointerId);
        return;
      }
      event.stopPropagation();
      applyPointer(event.clientX);
    },
    [applyPointer, clearDrag],
  );

  const endDrag = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      event.stopPropagation();
      clearDrag(event.pointerId);
    },
    [clearDrag],
  );

  useEffect(() => {
    if (!open) return;
    const releaseIfButtonUp = (event: globalThis.PointerEvent) => {
      if (!dragRef.current) return;
      clearDrag(event.pointerId);
    };
    const releaseMouse = () => {
      clearDrag(dragRef.current?.pointerId);
    };
    window.addEventListener("pointerup", releaseIfButtonUp);
    window.addEventListener("pointercancel", releaseIfButtonUp);
    window.addEventListener("mouseup", releaseMouse);
    return () => {
      window.removeEventListener("pointerup", releaseIfButtonUp);
      window.removeEventListener("pointercancel", releaseIfButtonUp);
      window.removeEventListener("mouseup", releaseMouse);
    };
  }, [clearDrag, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableKeyboardTarget(event.target)) return;

      if (event.key === " " || event.code === "Space") {
        event.preventDefault();
        onTogglePlay();
        return;
      }

      if (event.key === "Enter") {
        if (!canConfirm) return;
        event.preventDefault();
        onSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canConfirm, onSubmit, onTogglePlay, open]);

  if (!open) return null;

  const playheadPct = timeToPercent(playhead, duration);
  const startPct = timeToPercent(range.start, duration);
  const endPct = timeToPercent(range.end, duration);
  const selectionWidth = Math.max(0, endPct - startPct);
  const selectionDuration = Math.max(0, range.end - range.start);
  const atHead = duration > 0 && range.start <= SELECTION_EDGE_EPSILON_SEC;
  const atTail = duration > 0 && range.end >= duration - SELECTION_EDGE_EPSILON_SEC;
  const { startInset, endInset } = resolveVideoClipHandleInsets({
    duration,
    start: range.start,
    end: range.end,
    contentWidthPx: layout.contentWidthPx,
    insetPx: HANDLE_INSET_PX,
    edgeEpsilonSec: SELECTION_EDGE_EPSILON_SEC,
  });

  return (
    <div
      aria-label={t("clipPanel.label")}
      className="pointer-events-auto nodrag nopan nowheel absolute top-full left-1/2 flex w-max flex-col gap-1"
      style={{
        zIndex: 1200,
        marginTop: belowNodeAnchorMargin("0.75rem"),
        transform: followStyle.transform,
        transformOrigin: followStyle.transformOrigin,
      }}
    >
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-8 shrink-0 rounded-full bg-black/60 text-white hover:bg-black/70 hover:text-white"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label={t("clipPanel.close")}
        >
          <X />
        </Button>

        <div
          ref={trackRef}
          className={cn(
            "relative h-12 shrink-0 touch-none overflow-y-hidden rounded-xl select-none bg-muted [&::-webkit-scrollbar]:hidden",
            canScrollFilmstrip ? "overflow-x-auto" : "overflow-hidden",
          )}
          style={{
            width: layout.viewportWidthPx,
            scrollbarWidth: "none",
          }}
          onPointerDown={onTrackPointerDown}
          onPointerMove={onTrackPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={(event) => {
            if (event.buttons === 0) dragRef.current = null;
          }}
        >
          <div
            ref={filmstripRef}
            className="relative h-full"
            style={{ width: layout.contentWidthPx }}
          >
            <div className="flex h-full w-full">
              {filmstrip.length === 0 ? (
                <div className="h-full w-full bg-muted" />
              ) : (
                filmstrip.map((frame, index) => (
                  <img
                    key={`${frame.time}-${index}`}
                    src={frame.dataUrl}
                    alt=""
                    draggable={false}
                    className="h-full min-w-0 flex-1 object-cover"
                  />
                ))
              )}
            </div>

            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-black/50"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-black/50"
              style={{ width: `${Math.max(0, 100 - endPct)}%` }}
            />

            <div
              className={cn(
                "pointer-events-none absolute inset-y-0 border-2 border-white",
                atHead ? "rounded-l-xl" : "rounded-l-sm",
                atTail ? "rounded-r-xl" : "rounded-r-sm",
              )}
              style={{
                left: `${startPct}%`,
                width: `${selectionWidth}%`,
              }}
            />

            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 z-30 w-px -translate-x-1/2 bg-white drop-shadow-[0_0_1px_rgba(0,0,0,0.85)]"
              style={{ left: `${playheadPct}%` }}
            />

            <ClipHandle
              label={t("clipPanel.inPoint")}
              percent={startPct}
              insetPx={startInset}
              side="start"
              duration={duration}
              value={range.start}
              onPointerDown={(event) => beginDrag(event, "start")}
            />
            <ClipHandle
              label={t("clipPanel.outPoint")}
              percent={endPct}
              insetPx={endInset}
              side="end"
              duration={duration}
              value={range.end}
              onPointerDown={(event) => beginDrag(event, "end")}
            />

            {selectionWidth > 0 && (
              <div
                className="pointer-events-none absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${startPct + selectionWidth / 2}%` }}
              >
                <span className="rounded-full bg-black/80 px-2 py-0.5 text-xs tabular-nums text-white">
                  {formatVideoClipSelectionDuration(selectionDuration)}
                </span>
              </div>
            )}
          </div>
        </div>

        <Button
          type="button"
          size="icon-sm"
          className="size-8 shrink-0 rounded-full bg-white text-black hover:bg-white/90"
          disabled={confirmDisabled || isSubmitting}
          onClick={onSubmit}
          aria-label={t("clipPanel.confirm")}
        >
          <Check />
        </Button>
      </div>

      <div className="flex items-center gap-1 pl-10 text-xs text-muted-foreground">
        <kbd className="rounded-sm border border-border bg-background px-1 py-px font-sans">
          Enter
        </kbd>
        <span>{t("clipPanel.confirm")}</span>
      </div>
    </div>
  );
}
