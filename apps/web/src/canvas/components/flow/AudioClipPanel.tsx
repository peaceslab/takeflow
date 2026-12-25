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
import { Check, Pause, Play, X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { resolveCanvasNodeFollowStyle } from "@canvas/lib/flow/canvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import { cn } from "@canvas/lib/utils";
import {
  clampAudioClipRange,
  clientXToAudioTime,
  formatAudioClipSelectionDuration,
  isAudioWaveformScrollable,
  resolveAudioWaveformLayout,
} from "@canvas/lib/flow/audioClip";

export type AudioClipPanelProps = {
  open: boolean;
  duration: number;
  range: { start: number; end: number };
  playhead: number;
  isPlaying: boolean;
  isSubmitting: boolean;
  confirmDisabled: boolean;
  peaks: Float32Array | null;
  onRangeChange: (start: number, end: number) => void;
  onPlayheadChange: (time: number) => void;
  onTogglePlay: () => void;
  onSubmit: () => void;
  onClose: () => void;
};

type ClipDragMode = "start" | "end" | "range" | "playhead";

const HANDLE_HIT_PX = 10;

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
  const time = clientXToAudioTime(clientX, trackLeft, trackWidth, duration);
  if (time >= range.start && time <= range.end) return "range";
  return "playhead";
}

function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: Float32Array | null,
  width: number,
  height: number,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255,255,255,0.045)";
  ctx.fillRect(0, 0, width, height);
  if (!peaks || peaks.length === 0) return;
  const mid = height / 2;
  const gap = 1.5;
  const slot = width / peaks.length;
  const barWidth = Math.max(1.5, slot - gap);
  const maxBarHeight = height - 12;
  ctx.fillStyle = "rgba(228,228,231,0.86)";
  for (let i = 0; i < peaks.length; i += 1) {
    const amp = Math.max(0.08, peaks[i] ?? 0);
    const barHeight = Math.max(3, amp * maxBarHeight);
    const x = i * slot + (slot - barWidth) / 2;
    const y = mid - barHeight / 2;
    const radius = Math.min(barWidth / 2, barHeight / 2, 2);
    ctx.beginPath();
    ctx.roundRect(x, y, barWidth, barHeight, radius);
    ctx.fill();
  }
}

export function AudioClipPanel({
  open,
  duration,
  range,
  playhead,
  isPlaying,
  isSubmitting,
  confirmDisabled,
  peaks,
  onRangeChange,
  onPlayheadChange,
  onTogglePlay,
  onSubmit,
  onClose,
}: AudioClipPanelProps) {
  const t = useTranslations("flow");
  const zoom = useStore((s) => s.transform[2] || 1);
  const followStyle = resolveCanvasNodeFollowStyle(zoom);
  const trackRef = useRef<HTMLDivElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{
    mode: ClipDragMode;
    start: number;
    end: number;
    originTime: number;
    pointerId: number;
  } | null>(null);
  const layout = useMemo(() => resolveAudioWaveformLayout(duration), [duration]);
  const canScroll = isAudioWaveformScrollable(layout);
  const didCenterOnOpenRef = useRef(false);

  useLayoutEffect(() => {
    if (!open) {
      didCenterOnOpenRef.current = false;
      return;
    }
    if (didCenterOnOpenRef.current) return;
    const viewport = trackRef.current;
    if (!viewport) return;
    didCenterOnOpenRef.current = true;
    const center = (range.start + range.end) / 2;
    const x = duration > 0 ? (center / duration) * layout.contentWidthPx : 0;
    viewport.scrollLeft = Math.max(0, x - layout.viewportWidthPx / 2);
  }, [
    duration,
    layout.contentWidthPx,
    layout.viewportWidthPx,
    open,
    range.end,
    range.start,
  ]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !open) return;
    drawWaveform(canvas, peaks, layout.contentWidthPx, 48);
  }, [layout.contentWidthPx, open, peaks]);

  useEffect(() => {
    if (!open || !canScroll) return;
    const viewport = trackRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY;
      if (delta === 0) return;
      event.preventDefault();
      event.stopPropagation();
      viewport.scrollLeft += delta;
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [canScroll, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter" && !confirmDisabled && !isSubmitting) {
        event.preventDefault();
        onSubmit();
      }
      if (event.key === " " && !isSubmitting) {
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA")
        ) {
          return;
        }
        event.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmDisabled, isSubmitting, onSubmit, onTogglePlay, open]);

  const getWaveRect = useCallback(() => {
    return waveRef.current?.getBoundingClientRect() ?? null;
  }, []);

  const applyPointer = useCallback(
    (clientX: number) => {
      const drag = dragRef.current;
      const rect = getWaveRect();
      if (!drag || !rect) return;
      const time = clientXToAudioTime(clientX, rect.left, rect.width, duration);
      if (drag.mode === "start") {
        const next = clampAudioClipRange(duration, time, drag.end);
        onRangeChange(next.start, next.end);
        onPlayheadChange(next.start);
        return;
      }
      if (drag.mode === "end") {
        const next = clampAudioClipRange(duration, drag.start, time);
        onRangeChange(next.start, next.end);
        return;
      }
      if (drag.mode === "range") {
        const length = drag.end - drag.start;
        const delta = time - drag.originTime;
        const maxStart = Math.max(0, duration - length);
        const nextStart = Math.min(Math.max(0, drag.start + delta), maxStart);
        const next = clampAudioClipRange(
          duration,
          nextStart,
          nextStart + length,
        );
        onRangeChange(next.start, next.end);
        onPlayheadChange(next.start);
        return;
      }
      onPlayheadChange(time);
    },
    [duration, getWaveRect, onPlayheadChange, onRangeChange],
  );

  const beginDrag = (event: PointerEvent<HTMLDivElement>, mode?: ClipDragMode) => {
    if (isSubmitting) return;
    const rect = getWaveRect();
    if (!rect) return;
    const nextMode =
      mode ??
      resolveClipTrackHit(
        event.clientX,
        rect.left,
        rect.width,
        duration,
        range,
      );
    dragRef.current = {
      mode: nextMode,
      start: range.start,
      end: range.end,
      originTime: clientXToAudioTime(
        event.clientX,
        rect.left,
        rect.width,
        duration,
      ),
      pointerId: event.pointerId,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    applyPointer(event.clientX);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
    }
  };

  if (!open) return null;

  const playheadPct = timeToPercent(playhead, duration);
  function adjustBoundary(event: React.KeyboardEvent, side: "start" | "end") {
    if (isSubmitting || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 1 : 0.1;
    const value = event.key === "Home" ? 0 : event.key === "End" ? duration
      : range[side] + (["ArrowLeft", "ArrowDown"].includes(event.key) ? -step : step);
    const next = clampAudioClipRange(duration, side === "start" ? value : range.start, side === "end" ? value : range.end);
    onRangeChange(next.start, next.end);
    if (side === "start") onPlayheadChange(next.start);
  }

  const startPct = timeToPercent(range.start, duration);
  const endPct = timeToPercent(range.end, duration);
  const selectionWidth = Math.max(0, endPct - startPct);
  const selectionDuration = Math.max(0, range.end - range.start);

  return (
    <div
      aria-label={t("audioClipPanel.label")}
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
          aria-label={t("audioClipPanel.close")}
        >
          <X />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-8 shrink-0 rounded-full bg-black/60 text-white hover:bg-black/70 hover:text-white"
          onClick={onTogglePlay}
          disabled={isSubmitting}
          aria-label={isPlaying ? t("audioClipPanel.pause") : t("audioClipPanel.play")}
        >
          {isPlaying ? <Pause /> : <Play />}
        </Button>

        <div
          ref={trackRef}
          className={cn(
            "relative h-12 shrink-0 touch-none overflow-y-hidden rounded-xl select-none bg-muted [&::-webkit-scrollbar]:hidden",
            canScroll ? "overflow-x-auto" : "overflow-hidden",
          )}
          style={{
            width: layout.viewportWidthPx,
            scrollbarWidth: "none",
          }}
          onPointerDown={(event) => beginDrag(event)}
          onPointerMove={(event) => {
            if (!dragRef.current) return;
            applyPointer(event.clientX);
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div
            ref={waveRef}
            className="relative h-full"
            style={{ width: layout.contentWidthPx }}
          >
            <canvas ref={canvasRef} className="block h-full w-full" />

            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-black/50"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-black/50"
              style={{ width: `${Math.max(0, 100 - endPct)}%` }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 border-2 border-white"
              style={{
                left: `${startPct}%`,
                width: `${selectionWidth}%`,
              }}
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 z-30 w-px -translate-x-1/2 bg-white"
              style={{ left: `${playheadPct}%` }}
            />
            <div
              role="slider"
              aria-label={t("audioClipPanel.inPoint")}
              tabIndex={0}
              aria-valuemin={0}
              aria-valuemax={range.end}
              aria-valuenow={range.start}
              aria-valuetext={formatAudioClipSelectionDuration(range.start)}
              onKeyDown={event => adjustBoundary(event, "start")}
              className="absolute inset-y-0 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize items-center justify-center"
              style={{ left: `${startPct}%` }}
              onPointerDown={(event) => {
                event.stopPropagation();
                beginDrag(event, "start");
              }}
            >
              <span className="pointer-events-none h-8 w-0.5 rounded-full bg-white" />
            </div>
            <div
              role="slider"
              aria-label={t("audioClipPanel.outPoint")}
              tabIndex={0}
              aria-valuemin={range.start}
              aria-valuemax={duration}
              aria-valuenow={range.end}
              aria-valuetext={formatAudioClipSelectionDuration(range.end)}
              onKeyDown={event => adjustBoundary(event, "end")}
              className="absolute inset-y-0 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize items-center justify-center"
              style={{ left: `${endPct}%` }}
              onPointerDown={(event) => {
                event.stopPropagation();
                beginDrag(event, "end");
              }}
            >
              <span className="pointer-events-none h-8 w-0.5 rounded-full bg-white" />
            </div>
            {selectionWidth > 0 ? (
              <div
                className="pointer-events-none absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${startPct + selectionWidth / 2}%` }}
              >
                <span className="rounded-full bg-black/80 px-2 py-0.5 text-xs tabular-nums text-white">
                  {formatAudioClipSelectionDuration(selectionDuration)}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <Button
          type="button"
          size="icon-sm"
          className="size-8 shrink-0 rounded-full bg-white text-black hover:bg-white/90"
          disabled={confirmDisabled || isSubmitting}
          onClick={onSubmit}
          aria-label={t("audioClipPanel.confirm")}
        >
          <Check />
        </Button>
      </div>
    </div>
  );
}
