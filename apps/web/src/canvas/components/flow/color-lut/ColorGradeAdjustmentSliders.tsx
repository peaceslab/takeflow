"use client";

import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@canvas/components/ui/button";
import {
  COLOR_GRADE_ADJUSTMENT_KEYS,
  COLOR_GRADE_ADJUSTMENT_RANGES,
  formatColorGradeAdjustmentValue,
  hasColorGradeAdjustments,
  type ColorGradeAdjustmentKey,
  type ColorGradeAdjustments,
} from "@canvas/lib/flow/colorGrade";
import { cn } from "@canvas/lib/utils";

/** 与多角度面板同款：填充条从 0 点画到当前值，正负方向一眼可见。 */
export function CenteredSlider({
  label,
  min,
  max,
  step,
  value,
  disabled,
  onValueChange,
  onReset,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  onValueChange: (value: number) => void;
  onReset: () => void;
}) {
  const span = max - min;
  const percent = ((value - min) / span) * 100;
  const originPercent = ((0 - min) / span) * 100;
  const fillLeft = Math.min(percent, originPercent);
  const fillWidth = Math.abs(percent - originPercent);

  return (
    <div className={cn("relative h-8 min-w-0 flex-1", disabled && "opacity-50")}>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 overflow-hidden rounded-full bg-foreground/10">
        <div
          className="absolute inset-y-0 bg-foreground"
          style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
        />
      </div>
      <div
        className="pointer-events-none absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-foreground shadow-sm"
        style={{ left: `calc(${percent}% - 5px)` }}
      />
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        className="absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none p-0 opacity-0 disabled:cursor-not-allowed"
        onChange={(event) => onValueChange(Number(event.target.value))}
        onDoubleClick={onReset}
        onPointerDown={(event) => event.stopPropagation()}
      />
    </div>
  );
}

export function ColorGradeAdjustmentSliders({
  adjustments,
  disabled,
  onChange,
  onReset,
  onResetAll,
  resetAllLabel,
}: {
  adjustments: ColorGradeAdjustments;
  disabled?: boolean;
  onChange: (key: ColorGradeAdjustmentKey, value: number) => void;
  onReset: (key: ColorGradeAdjustmentKey) => void;
  onResetAll: () => void;
  resetAllLabel?: string;
}) {
  const t = useTranslations("flow");
  return (
    <div className="flex flex-col gap-1">
      {COLOR_GRADE_ADJUSTMENT_KEYS.map((key) => {
        const range = COLOR_GRADE_ADJUSTMENT_RANGES[key];
        const value = adjustments[key];
        const label = t(`colorLut.adjustments.${key}`);
        return (
          <div key={key} className="flex items-center gap-3">
            <span className="w-20 shrink-0 truncate text-xs font-medium text-muted-foreground">
              {label}
            </span>
            <CenteredSlider
              label={label}
              min={range.min}
              max={range.max}
              step={range.step}
              value={value}
              disabled={disabled}
              onValueChange={(next) => onChange(key, next)}
              onReset={() => onReset(key)}
            />
            <span className="w-10 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-foreground/80">
              {formatColorGradeAdjustmentValue(key, value)}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className={cn("size-6 shrink-0", value === 0 && "invisible")}
              disabled={disabled || value === 0}
              onClick={() => onReset(key)}
              aria-label={t("colorLut.resetOne", { name: label })}
              title={t("colorLut.resetOne", { name: label })}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        );
      })}
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-muted-foreground"
          disabled={disabled || !hasColorGradeAdjustments(adjustments)}
          onClick={onResetAll}
        >
          {resetAllLabel ?? t("colorLut.resetAll")}
        </Button>
      </div>
    </div>
  );
}
