"use client";

import { useTranslations } from "next-intl";
import { Pipette, RotateCcw } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  HSL_ADJUSTMENT_KEYS,
  HSL_BANDS,
  ZERO_HSL_ADJUSTMENT,
  formatHslValue,
  hasColorHslAdjustments,
  isHslBandAdjusted,
  type ColorHsl,
  type HslAdjustmentKey,
  type HslBand,
} from "@canvas/lib/flow/colorHsl";
import { cn } from "@canvas/lib/utils";
import { CenteredSlider } from "./ColorGradeAdjustmentSliders";

const BAND_SWATCH: Record<HslBand, string> = {
  red: "bg-red-500",
  orange: "bg-orange-500",
  yellow: "bg-yellow-400",
  green: "bg-green-500",
  aqua: "bg-cyan-400",
  blue: "bg-blue-500",
  purple: "bg-violet-500",
  magenta: "bg-fuchsia-500",
};

export function ColorHslEditor({
  hsl,
  selectedBand,
  picking,
  disabled,
  onSelectBand,
  onTogglePicking,
  onChange,
  onReset,
}: {
  hsl?: ColorHsl;
  selectedBand: HslBand;
  picking: boolean;
  disabled?: boolean;
  onSelectBand: (band: HslBand) => void;
  onTogglePicking: () => void;
  onChange: (band: HslBand, key: HslAdjustmentKey, value: number) => void;
  onReset: () => void;
}) {
  const t = useTranslations("flow");
  const values = hsl?.[selectedBand] ?? ZERO_HSL_ADJUSTMENT;
  const bandLabel = t(`colorLut.advanced.hsl.bands.${selectedBand}`);
  const adjusted = hasColorHslAdjustments(hsl);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {HSL_BANDS.map((band) => {
          const label = t(`colorLut.advanced.hsl.bands.${band}`);
          return (
            <button
              key={band}
              type="button"
              aria-pressed={selectedBand === band}
              aria-label={label}
              title={label}
              disabled={disabled}
              onClick={() => onSelectBand(band)}
              className={cn(
                "relative size-6 shrink-0 rounded-full ring-offset-2 ring-offset-background outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                BAND_SWATCH[band],
                selectedBand === band && "ring-2 ring-foreground",
              )}
            >
              {isHslBandAdjusted(hsl?.[band]) && (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-2 left-1/2 size-1 -translate-x-1/2 rounded-full bg-primary"
                />
              )}
            </button>
          );
        })}
        <Button
          type="button"
          size="icon"
          variant={picking ? "secondary" : "ghost"}
          className="ml-auto size-7"
          aria-pressed={picking}
          aria-label={t("colorLut.advanced.hsl.picker")}
          title={t("colorLut.advanced.hsl.picker")}
          disabled={disabled}
          onClick={onTogglePicking}
        >
          <Pipette className="size-4" />
        </Button>
      </div>

      <div className="flex flex-col gap-1">
        {HSL_ADJUSTMENT_KEYS.map((key) => {
          const label = t(`colorLut.advanced.hsl.${key}`);
          return (
            <div key={key} className="flex items-center gap-3">
              <span className="w-20 shrink-0 truncate text-xs font-medium text-muted-foreground">
                {label}
              </span>
              <CenteredSlider
                label={`${bandLabel} ${label}`}
                min={-100}
                max={100}
                step={1}
                value={values[key]}
                disabled={disabled}
                onValueChange={(next) => onChange(selectedBand, key, next)}
                onReset={() => onChange(selectedBand, key, 0)}
              />
              <span className="w-10 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-foreground/80">
                {formatHslValue(values[key])}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {picking
            ? t("colorLut.advanced.hsl.pickerActive")
            : adjusted
              ? null
              : t("colorLut.advanced.hsl.hint")}
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
          disabled={disabled || !adjusted}
          onClick={onReset}
        >
          <RotateCcw className="size-3.5" />
          {t("colorLut.advanced.hsl.reset")}
        </Button>
      </div>
    </div>
  );
}
