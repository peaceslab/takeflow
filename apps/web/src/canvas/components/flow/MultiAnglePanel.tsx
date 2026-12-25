"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw, X } from "lucide-react";

import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import { Button } from "@canvas/components/ui/button";
import { Switch } from "@canvas/components/ui/switch";
import {
  clampMultiAngle,
  dragMultiAngle,
  formatZoom,
  multiAngleCubeTransform,
  tiltToDegrees,
} from "@canvas/lib/flow/multiAngleParams";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import { cn } from "@canvas/lib/utils";

import type { MultiAngleState } from "@canvas/lib/flow/multiAngleParams";

/** Half of the 60px cube. Each face sits this far from the center. */
const FACE_HALF = "30px";

type CubeDrag = {
  pointerId: number;
  startX: number;
  startY: number;
  state: MultiAngleState;
};

export type MultiAnglePanelProps = {
  imageUrl: string;
  state: MultiAngleState;
  generateDisabled: boolean;
  onChange: (state: MultiAngleState) => void;
  onReset: () => void;
  onClose: () => void;
  onGenerate: () => void;
};

function Face({
  transform,
  className,
  children,
}: {
  transform: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "absolute inset-0 flex select-none items-center justify-center rounded-sm border backface-hidden",
        className,
      )}
      style={{ transform, backfaceVisibility: "hidden" }}
    >
      {children}
    </div>
  );
}

function AngleSlider({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  origin,
  onValueChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  origin: number;
  onValueChange: (value: number) => void;
}) {
  const span = max - min;
  const percent = ((value - min) / span) * 100;
  const originPercent = ((origin - min) / span) * 100;
  const fillLeft = Math.min(percent, originPercent);
  const fillWidth = Math.abs(percent - originPercent);

  return (
    <div className="flex h-8 w-full items-center gap-3">
      <span className="w-16 shrink-0 text-xs font-medium text-white/40">
        {label}
      </span>
      <div className="relative h-8 min-w-0 flex-1">
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 overflow-hidden rounded-full bg-white/10">
          <div
            className="absolute inset-y-0 bg-white"
            style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
          />
        </div>
        <div
          className="pointer-events-none absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-white shadow-sm"
          style={{ left: `calc(${percent}% - 5px)` }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          className="absolute inset-0 z-20 m-0 h-full w-full cursor-pointer appearance-none p-0 opacity-0"
          onChange={(event) => onValueChange(Number(event.target.value))}
          onPointerDown={(event) => event.stopPropagation()}
        />
      </div>
      <span className="w-12 shrink-0 text-right font-mono text-xs font-semibold text-white/80">
        {valueLabel}
      </span>
    </div>
  );
}

export function MultiAnglePanel({
  imageUrl,
  state,
  generateDisabled,
  onChange,
  onReset,
  onClose,
  onGenerate,
}: MultiAnglePanelProps) {
  const t = useTranslations("flow");
  const followStyle = useCanvasNodeFollowStyle("top");
  const dragRef = useRef<CubeDrag | null>(null);
  const [dragging, setDragging] = useState(false);

  const commit = (partial: Partial<MultiAngleState>) => {
    onChange(clampMultiAngle({ ...state, ...partial }));
  };

  const onCubePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      state: {
        rotation: state.rotation,
        tilt: state.tilt,
        zoom: state.zoom,
        wideAngle: state.wideAngle,
      },
    };
  };

  const onCubePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    event.preventDefault();
    onChange(
      dragMultiAngle(
        drag.state,
        event.clientX - drag.startX,
        event.clientY - drag.startY,
      ),
    );
  };

  const endCubeDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div
      className="nodrag nopan nowheel prevent-zoom pointer-events-auto absolute left-1/2 top-full w-max rounded-2xl border border-border bg-popover text-popover-foreground shadow-lg"
      style={{ zIndex: 1200, marginTop: belowNodeAnchorMargin("1rem"), ...followStyle }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-sm font-semibold">{t("multiAngle.title")}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-white/40 hover:text-white"
          onClick={onClose}
          aria-label={t("multiAngle.close")}
        >
          <X />
        </Button>
      </div>

      <div className="flex gap-4 px-4 pb-4">
        <div
          className="relative flex h-60 w-60 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/5 bg-white/5"
          style={{ perspective: "1000px" }}
        >
          <div
            className="relative size-15 cursor-grab touch-none select-none active:cursor-grabbing"
            style={{
              transformStyle: "preserve-3d",
              transform: multiAngleCubeTransform(state),
              transition: dragging
                ? "none"
                : "transform 0.5s cubic-bezier(0.2, 1, 0.3, 1)",
            }}
            onPointerDown={onCubePointerDown}
            onPointerMove={onCubePointerMove}
            onPointerUp={endCubeDrag}
            onPointerCancel={endCubeDrag}
          >
            <Face
              transform={`rotateY(0deg) translateZ(${FACE_HALF})`}
              className="overflow-hidden border-white/20 bg-neutral-700"
            >
              <img
                src={imageUrl}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
            </Face>
            <Face
              transform={`rotateY(180deg) translateZ(${FACE_HALF})`}
              className="border-white/10 bg-neutral-900 text-[10px] font-bold text-white/30"
            >
              {t("multiAngle.faceBack")}
            </Face>
            <Face
              transform={`rotateY(-90deg) translateZ(${FACE_HALF})`}
              className="border-white/10 bg-neutral-900 text-[10px] font-bold text-white/30"
            >
              {t("multiAngle.faceLeft")}
            </Face>
            <Face
              transform={`rotateY(90deg) translateZ(${FACE_HALF})`}
              className="border-white/10 bg-neutral-900 text-[10px] font-bold text-white/30"
            >
              {t("multiAngle.faceRight")}
            </Face>
            <Face
              transform={`rotateX(90deg) translateZ(${FACE_HALF})`}
              className="border-white/10 bg-neutral-900 text-[10px] font-bold text-white/30"
            >
              {t("multiAngle.faceTop")}
            </Face>
            <Face
              transform={`rotateX(-90deg) translateZ(${FACE_HALF})`}
              className="border-white/10 bg-neutral-900 text-[10px] font-bold text-white/30"
            >
              {t("multiAngle.faceBottom")}
            </Face>
          </div>
          <button
            type="button"
            className="absolute bottom-3 left-3 inline-flex items-center gap-1 text-xs text-white/50 hover:text-white"
            onClick={onReset}
          >
            <RefreshCw className="size-3" />
            {t("multiAngle.reset")}
          </button>
        </div>

        <div className="flex w-56 flex-col justify-center">
          <div className="space-y-4">
            <AngleSlider
              label={t("multiAngle.rotation")}
              valueLabel={`${state.rotation}°`}
              min={-90}
              max={90}
              step={1}
              value={state.rotation}
              origin={0}
              onValueChange={(rotation) => commit({ rotation })}
            />
            <AngleSlider
              label={t("multiAngle.tilt")}
              valueLabel={`${tiltToDegrees(state.tilt)}°`}
              min={-1}
              max={1}
              step={0.01}
              value={state.tilt}
              origin={0}
              onValueChange={(tilt) => commit({ tilt })}
            />
            <AngleSlider
              label={t("multiAngle.zoom")}
              valueLabel={formatZoom(state.zoom)}
              min={0}
              max={10}
              step={0.1}
              value={state.zoom}
              origin={0}
              onValueChange={(zoom) => commit({ zoom })}
            />
            <div className="flex items-center justify-between py-1">
              <span className="text-xs font-semibold text-white/50">
                {t("multiAngle.wide")}
              </span>
              <Switch
                checked={state.wideAngle}
                onCheckedChange={(checked) => commit({ wideAngle: checked })}
                aria-label={t("multiAngle.wide")}
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <FlowSubmitPill
              disabled={generateDisabled}
              onSubmit={onGenerate}
              submitTitle={t("multiAngle.generate")}
              ariaLabel={t("multiAngle.generate")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
