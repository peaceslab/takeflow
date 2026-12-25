"use client";

import { useTranslations } from "next-intl";
import { useStore } from "@xyflow/react";
import { Check, Pause, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Slider } from "@canvas/components/ui/slider";
import { resolveCanvasNodeFollowStyle } from "@canvas/lib/flow/canvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import {
  AUDIO_ADJUST_FADE_MAX_SEC,
  AUDIO_ADJUST_PITCH_MAX,
  AUDIO_ADJUST_PITCH_MIN,
  AUDIO_ADJUST_SPEED_MAX,
  AUDIO_ADJUST_SPEED_MIN,
  AUDIO_ADJUST_VOLUME_MAX,
  AUDIO_ADJUST_VOLUME_MIN,
  type AudioAdjustParams,
} from "@canvas/lib/flow/audioAdjust";

export type AudioAdjustPanelProps = {
  open: boolean;
  duration: number;
  params: AudioAdjustParams;
  isPreviewing: boolean;
  isSubmitting: boolean;
  confirmDisabled: boolean;
  onParamsChange: (patch: Partial<AudioAdjustParams>) => void;
  onPreview: () => void;
  onReset: () => void;
  onSubmit: () => void;
  onClose: () => void;
};

function AdjustSlider({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  disabled,
  onChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid grid-cols-[52px_1fr_52px] items-center gap-2 text-xs text-white/80">
      <span>{label}</span>
      <Slider
        min={min}
        max={max}
        step={step}
        value={[value]}
        disabled={disabled}
        onValueChange={(next) => onChange(next[0] ?? value)}
      />
      <span className="text-right tabular-nums text-white">{valueLabel}</span>
    </label>
  );
}

export function AudioAdjustPanel({
  open,
  duration,
  params,
  isPreviewing,
  isSubmitting,
  confirmDisabled,
  onParamsChange,
  onPreview,
  onReset,
  onSubmit,
  onClose,
}: AudioAdjustPanelProps) {
  const t = useTranslations("flow");
  const zoom = useStore((s) => s.transform[2] || 1);
  const followStyle = resolveCanvasNodeFollowStyle(zoom);
  const fadeMax = Math.min(
    AUDIO_ADJUST_FADE_MAX_SEC,
    duration > 0 ? duration / 2 : AUDIO_ADJUST_FADE_MAX_SEC,
  );

  if (!open) return null;

  return (
    <div
      aria-label={t("audioAdjustPanel.label")}
      className="pointer-events-auto nodrag nopan nowheel absolute top-full left-1/2 w-[320px]"
      style={{
        zIndex: 1200,
        marginTop: belowNodeAnchorMargin("0.75rem"),
        transform: followStyle.transform,
        transformOrigin: followStyle.transformOrigin,
      }}
    >
      <div className="rounded-2xl border border-white/10 bg-[#2c2c2e]/95 p-3 shadow-[0_10px_28px_rgba(0,0,0,0.38)] backdrop-blur-md">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm text-white">{t("audioAdjustPanel.label")}</span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8 rounded-full text-white hover:bg-white/10 hover:text-white"
              onClick={onPreview}
              disabled={isSubmitting}
              aria-label={
                isPreviewing
                  ? t("audioAdjustPanel.pause")
                  : t("audioAdjustPanel.preview")
              }
            >
              {isPreviewing ? <Pause /> : <Play />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8 rounded-full text-white hover:bg-white/10 hover:text-white"
              onClick={onReset}
              disabled={isSubmitting}
              aria-label={t("audioAdjustPanel.reset")}
            >
              <RotateCcw />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8 rounded-full text-white hover:bg-white/10 hover:text-white"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label={t("audioAdjustPanel.close")}
            >
              <X />
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <AdjustSlider
            label={t("audioAdjustPanel.volume")}
            valueLabel={`${Math.round(params.volume * 100)}%`}
            min={AUDIO_ADJUST_VOLUME_MIN}
            max={AUDIO_ADJUST_VOLUME_MAX}
            step={0.01}
            value={params.volume}
            disabled={isSubmitting}
            onChange={(volume) => onParamsChange({ volume })}
          />
          <AdjustSlider
            label={t("audioAdjustPanel.speed")}
            valueLabel={`${params.speed.toFixed(2)}x`}
            min={AUDIO_ADJUST_SPEED_MIN}
            max={AUDIO_ADJUST_SPEED_MAX}
            step={0.05}
            value={params.speed}
            disabled={isSubmitting}
            onChange={(speed) => onParamsChange({ speed })}
          />
          <AdjustSlider
            label={t("audioAdjustPanel.pitch")}
            valueLabel={`${params.pitch > 0 ? "+" : ""}${params.pitch}`}
            min={AUDIO_ADJUST_PITCH_MIN}
            max={AUDIO_ADJUST_PITCH_MAX}
            step={1}
            value={params.pitch}
            disabled={isSubmitting}
            onChange={(pitch) => onParamsChange({ pitch })}
          />
          <AdjustSlider
            label={t("audioAdjustPanel.fadeIn")}
            valueLabel={`${params.fadeIn.toFixed(1)}s`}
            min={0}
            max={fadeMax}
            step={0.1}
            value={params.fadeIn}
            disabled={isSubmitting}
            onChange={(fadeIn) => onParamsChange({ fadeIn })}
          />
          <AdjustSlider
            label={t("audioAdjustPanel.fadeOut")}
            valueLabel={`${params.fadeOut.toFixed(1)}s`}
            min={0}
            max={fadeMax}
            step={0.1}
            value={params.fadeOut}
            disabled={isSubmitting}
            onChange={(fadeOut) => onParamsChange({ fadeOut })}
          />
        </div>

        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            size="sm"
            className="h-8 rounded-full bg-white px-3 text-black hover:bg-white/90"
            disabled={confirmDisabled || isSubmitting}
            onClick={onSubmit}
          >
            <Check className="mr-1 size-4" />
            {t("audioAdjustPanel.confirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}
