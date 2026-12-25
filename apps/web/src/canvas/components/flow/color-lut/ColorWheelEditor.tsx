"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { RotateCcw } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  WHEEL_FINE_FACTOR,
  WHEEL_RADIUS,
  WHEEL_ZONES,
  ZERO_COLOR_WHEEL,
  clampWheelPoint,
  formatWheelLuma,
  hasColorWheels,
  isWheelAdjusted,
  readWheelPress,
  wheelPolar,
  type ColorWheels,
  type WheelZone,
} from "@canvas/lib/flow/colorWheels";
import { cn } from "@canvas/lib/utils";
import { CenteredSlider } from "./ColorGradeAdjustmentSliders";

/** 色轮约定向右为 0°（红）、逆时针增加；CSS 锥形渐变从右侧起顺时针走，所以色相按递减排列。 */
const WHEEL_BACKGROUND = [
  "radial-gradient(closest-side, hsl(0 0% 50%), hsl(0 0% 50% / 0))",
  "conic-gradient(from 90deg, hsl(0 100% 50%), hsl(300 100% 50%), hsl(240 100% 50%), hsl(180 100% 50%), hsl(120 100% 50%), hsl(60 100% 50%), hsl(0 100% 50%))",
].join(", ");
const ARROW_STEPS: Partial<Record<string, readonly [number, number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

type WheelPoint = { x: number; y: number };
type DragState = { pointerId: number; clientX: number; clientY: number; point: WheelPoint };

const limitToCircle = ({ x, y }: WheelPoint): WheelPoint => {
  const length = Math.hypot(x, y);
  if (length <= WHEEL_RADIUS) return { x, y };
  return { x: (x * WHEEL_RADIUS) / length, y: (y * WHEEL_RADIUS) / length };
};

export function ColorWheelEditor({
  wheels,
  disabled,
  onPointChange,
  onLumaChange,
  onReset,
}: {
  wheels?: ColorWheels;
  disabled?: boolean;
  onPointChange: (zone: WheelZone, point: WheelPoint) => void;
  onLumaChange: (zone: WheelZone, value: number) => void;
  onReset: (zone: WheelZone) => void;
}) {
  const t = useTranslations("flow");
  const [zone, setZone] = useState<WheelZone>(
    () => WHEEL_ZONES.find((value) => isWheelAdjusted(wheels?.[value])) ?? "shadows",
  );
  const dragRef = useRef<DragState | null>(null);
  const discRef = useRef<HTMLDivElement>(null);
  const wheel = wheels?.[zone] ?? ZERO_COLOR_WHEEL;
  // 两次 pointermove 之间可能还没重绘，所以记住最近一次提交的点；外部改点后再对齐。
  const committedRef = useRef<WheelPoint>({ x: wheel.x, y: wheel.y });
  useEffect(() => {
    committedRef.current = { x: wheel.x, y: wheel.y };
  }, [zone, wheel.x, wheel.y]);
  const zoneLabel = t(`colorLut.advanced.wheels.zones.${zone}`);
  const lumaLabel = t("colorLut.advanced.wheels.luma");
  const polar = wheelPolar(wheel.x, wheel.y);
  const hueText = polar.strength === 0 ? "\u2014" : `${polar.hue}°`;
  const adjusted = hasColorWheels(wheels);

  // 拖动时累计的是小数位置，这里才取整；取整结果没变就不更新状态，避免 Shift 微调时每帧重绘预览。
  const commit = (point: WheelPoint) => {
    const next = clampWheelPoint(point.x, point.y);
    const last = committedRef.current;
    if (next.x === last.x && next.y === last.y) return;
    committedRef.current = next;
    onPointChange(zone, next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    const rect = discRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pressed = readWheelPress(
      event.clientX - rect.left,
      event.clientY - rect.top,
      rect.width,
      rect.height,
    );
    if (!pressed) return;
    event.preventDefault();
    event.currentTarget.focus();
    const start = event.shiftKey ? { x: wheel.x, y: wheel.y } : limitToCircle(pressed);
    if (!event.shiftKey) commit(start);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    dragRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      point: start,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (disabled) {
      dragRef.current = null;
      return;
    }
    const width = discRef.current?.getBoundingClientRect().width ?? 0;
    if (width === 0) return;
    const scale = ((WHEEL_RADIUS * 2) / width) * (event.shiftKey ? WHEEL_FINE_FACTOR : 1);
    const point = limitToCircle({
      x: drag.point.x + (event.clientX - drag.clientX) * scale,
      y: drag.point.y - (event.clientY - drag.clientY) * scale,
    });
    dragRef.current = { ...drag, clientX: event.clientX, clientY: event.clientY, point };
    commit(point);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    commit({ x: committedRef.current.x + step[0], y: committedRef.current.y + step[1] });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1">
        {WHEEL_ZONES.map((value) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={zone === value ? "secondary" : "ghost"}
            className="h-7 gap-1 px-2 text-xs"
            aria-pressed={zone === value}
            disabled={disabled}
            onClick={() => setZone(value)}
          >
            {t(`colorLut.advanced.wheels.zones.${value}`)}
            {isWheelAdjusted(wheels?.[value]) && (
              <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
            )}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto h-7 gap-1 px-2 text-xs text-muted-foreground"
          disabled={disabled || !isWheelAdjusted(wheel)}
          onClick={() => onReset(zone)}
        >
          <RotateCcw className="size-3.5" />
          {t("colorLut.advanced.wheels.reset")}
        </Button>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={t("colorLut.advanced.wheels.label", { zone: zoneLabel })}
          aria-valuemin={0}
          aria-valuemax={WHEEL_RADIUS}
          aria-valuenow={polar.strength}
          aria-valuetext={t("colorLut.advanced.wheels.valueText", {
            hue: hueText,
            strength: polar.strength,
          })}
          aria-disabled={disabled || undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => {
            if (!disabled) commit({ x: 0, y: 0 });
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "relative shrink-0 touch-none rounded-full p-1.5 outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring",
            disabled ? "cursor-not-allowed opacity-50" : "cursor-crosshair",
          )}
        >
          <div
            ref={discRef}
            aria-hidden="true"
            className="pointer-events-none relative size-48 rounded-full"
            style={{ backgroundImage: WHEEL_BACKGROUND }}
          >
            <span className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/40" />
            <span
              className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
              style={{ left: `${50 + wheel.x / 2}%`, top: `${50 - wheel.y / 2}%` }}
            />
          </div>
        </div>
        <div className="flex gap-4 font-mono text-xs tabular-nums text-muted-foreground">
          <span>
            {t("colorLut.advanced.wheels.hue")} {hueText}
          </span>
          <span>
            {t("colorLut.advanced.wheels.strength")} {polar.strength}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-20 shrink-0 truncate text-xs font-medium text-muted-foreground">
          {lumaLabel}
        </span>
        <CenteredSlider
          label={`${zoneLabel} ${lumaLabel}`}
          min={-100}
          max={100}
          step={1}
          value={wheel.luma}
          disabled={disabled}
          onValueChange={(next) => onLumaChange(zone, next)}
          onReset={() => onLumaChange(zone, 0)}
        />
        <span className="w-10 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-foreground/80">
          {formatWheelLuma(wheel.luma)}
        </span>
      </div>

      {!adjusted && <p className="text-xs text-muted-foreground">{t("colorLut.advanced.wheels.hint")}</p>}
    </div>
  );
}
