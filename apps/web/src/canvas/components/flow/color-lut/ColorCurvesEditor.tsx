"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { RotateCcw } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  CURVE_CHANNELS,
  CURVE_MAX_POINTS,
  CURVE_MIN_GAP,
  CURVE_PRESET_IDS,
  IDENTITY_CURVE,
  createCurveEvaluator,
  hasColorCurves,
  isIdentityCurve,
  type ColorCurves,
  type CurveChannel,
  type CurvePoint,
  type CurvePresetId,
} from "@canvas/lib/flow/colorCurves";
import { cn } from "@canvas/lib/utils";

const VIEW = 100;
const HIT_RADIUS_PX = 8;
const PATH_SAMPLES = 64;
const GRID_LINES = [25, 50, 75];
const CHANNEL_STROKE: Record<CurveChannel, string> = {
  master: "stroke-foreground",
  red: "stroke-red-500",
  green: "stroke-green-500",
  blue: "stroke-blue-500",
};

export function ColorCurvesEditor({
  curves,
  histogram,
  disabled,
  onChange,
  onReset,
  onPreset,
}: {
  curves?: ColorCurves;
  histogram: Float32Array | null;
  disabled?: boolean;
  onChange: (channel: CurveChannel, points: CurvePoint[]) => void;
  onReset: (channel: CurveChannel) => void;
  onPreset: (id: CurvePresetId) => void;
}) {
  const t = useTranslations("flow");
  const [channel, setChannel] = useState<CurveChannel>("master");
  const dragIndexRef = useRef<number | null>(null);
  const points = curves?.[channel] ?? IDENTITY_CURVE;
  const pointsRef = useRef(points);
  useEffect(() => {
    if (dragIndexRef.current === null) pointsRef.current = points;
  }, [points]);
  const channelLabel = t(`colorLut.advanced.curves.channels.${channel}`);

  const curvePath = useMemo(() => {
    const evaluate = createCurveEvaluator(points);
    return Array.from({ length: PATH_SAMPLES + 1 }, (_, i) => {
      const x = i / PATH_SAMPLES;
      return `${i === 0 ? "M" : "L"}${x * VIEW},${(1 - evaluate(x)) * VIEW}`;
    }).join(" ");
  }, [points]);

  const histogramPath = useMemo(() => {
    if (!histogram) return null;
    const step = VIEW / histogram.length;
    const tops = Array.from(histogram, (value, i) => {
      const y = (1 - value) * VIEW;
      return `L${i * step},${y} L${(i + 1) * step},${y}`;
    });
    return `M0,${VIEW} ${tops.join(" ")} L${VIEW},${VIEW} Z`;
  }, [histogram]);

  const toCurveSpace = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1),
      y: Math.min(Math.max(1 - (event.clientY - rect.top) / rect.height, 0), 1),
      rect,
    };
  };

  const findPoint = (clientX: number, clientY: number, rect: DOMRect) =>
    points.findIndex(
      ([px, py]) =>
        Math.hypot(rect.left + px * rect.width - clientX, rect.top + (1 - py) * rect.height - clientY) <=
        HIT_RADIUS_PX,
    );

  const movePoint = (index: number, x: number, y: number) => {
    const current = pointsRef.current;
    const next = current.map((point) => [point[0], point[1]] as CurvePoint);
    const isEndpoint = index === 0 || index === next.length - 1;
    const nextX = isEndpoint
      ? next[index][0]
      : Math.min(
          Math.max(x, next[index - 1][0] + CURVE_MIN_GAP),
          next[index + 1][0] - CURVE_MIN_GAP,
        );
    next[index] = [nextX, y];
    pointsRef.current = next;
    onChange(channel, next);
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (disabled || event.button !== 0) return;
    event.stopPropagation();
    const { x, y, rect } = toCurveSpace(event);
    let index = findPoint(event.clientX, event.clientY, rect);
    if (index < 0) {
      if (points.length >= CURVE_MAX_POINTS) return;
      const insertAt = points.findIndex(([px]) => px > x);
      if (insertAt <= 0) return;
      if (x - points[insertAt - 1][0] < CURVE_MIN_GAP || points[insertAt][0] - x < CURVE_MIN_GAP) return;
      const inserted = [...points.slice(0, insertAt), [x, y] as CurvePoint, ...points.slice(insertAt)];
      pointsRef.current = inserted;
      onChange(channel, inserted);
      index = insertAt;
    }
    dragIndexRef.current = index;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 指针在按下瞬间已失效时会抛 NotFoundError，这次就不拖动。
      dragIndexRef.current = null;
    }
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const index = dragIndexRef.current;
    if (index === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { x, y } = toCurveSpace(event);
    movePoint(index, x, y);
  };

  const endDrag = (event: PointerEvent<SVGSVGElement>) => {
    dragIndexRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDoubleClick = (event: MouseEvent<SVGSVGElement>) => {
    if (disabled) return;
    const index = findPoint(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
    if (index <= 0 || index >= points.length - 1) return;
    onChange(channel, points.filter((_, i) => i !== index));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1">
        {CURVE_CHANNELS.map((value) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={channel === value ? "secondary" : "ghost"}
            className="h-7 gap-1 px-2 text-xs"
            aria-pressed={channel === value}
            onClick={() => setChannel(value)}
          >
            {t(`colorLut.advanced.curves.channels.${value}`)}
            {!isIdentityCurve(curves?.[value]) && (
              <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
            )}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto h-7 gap-1 px-2 text-xs text-muted-foreground"
          disabled={disabled || isIdentityCurve(curves?.[channel])}
          onClick={() => onReset(channel)}
        >
          <RotateCcw className="size-3.5" />
          {t("colorLut.advanced.curves.reset")}
        </Button>
      </div>

      <svg
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t("colorLut.advanced.curves.label", { channel: channelLabel })}
        className={cn(
          "size-60 touch-none self-center rounded-md border border-border bg-muted/30",
          disabled ? "cursor-not-allowed opacity-50" : "cursor-crosshair",
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={handleDoubleClick}
      >
        {histogramPath && <path d={histogramPath} className="fill-foreground/10" />}
        {GRID_LINES.map((value) => (
          <g key={value} className="stroke-border">
            <line x1={value} y1={0} x2={value} y2={VIEW} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <line x1={0} y1={value} x2={VIEW} y2={value} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        <line
          x1={0}
          y1={VIEW}
          x2={VIEW}
          y2={0}
          className="stroke-muted-foreground/40"
          strokeWidth={1}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={curvePath}
          fill="none"
          className={CHANNEL_STROKE[channel]}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={x * VIEW}
            cy={(1 - y) * VIEW}
            r={2}
            className={cn("fill-background", CHANNEL_STROKE[channel])}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>

      <div className="flex flex-wrap gap-1">
        {CURVE_PRESET_IDS.map((id) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={disabled}
            onClick={() => onPreset(id)}
          >
            {t(`colorLut.advanced.curves.presets.${id}`)}
          </Button>
        ))}
      </div>
      {!hasColorCurves(curves) && (
        <p className="text-xs text-muted-foreground">{t("colorLut.advanced.curves.hint")}</p>
      )}
    </div>
  );
}
