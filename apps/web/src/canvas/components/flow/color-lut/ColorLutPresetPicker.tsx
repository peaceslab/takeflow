"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Ban, Loader2, Palette } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Skeleton } from "@canvas/components/ui/skeleton";
import type { ColorLutTool } from "@canvas/hooks/flow/node/useColorLutTools";
import { resolveColorLutName } from "@canvas/lib/flow/colorLut";
import { cn } from "@canvas/lib/utils";
import { COLOR_LUT_NONE_THUMB_ID, useColorLutLiveThumbs } from "./ColorLutLiveThumbs";

function PresetTile({
  label,
  selected,
  disabled,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      disabled={disabled}
      className="group flex w-32 shrink-0 snap-start flex-col items-center gap-2 text-center outline-none disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={cn(
          "block w-full rounded-[11px] p-0.5 transition duration-200",
          selected
            ? "bg-white shadow-[0_6px_18px_-6px_rgba(255,255,255,0.35)]"
            : "bg-transparent group-hover:-translate-y-0.5 group-hover:bg-[#3a3a40] group-active:scale-[0.96]",
        )}
      >
        <span
          className={cn(
            "relative block h-[70px] w-full overflow-hidden rounded-[9px] border-2 border-transparent bg-[#0d0d0f]",
            selected && "border-[#151517]",
          )}
        >
          {children}
        </span>
      </span>
      <span
        className={cn(
          "w-full truncate text-xs tracking-wide text-[#77797f] transition-colors group-hover:text-[#c3c5ca]",
          selected && "font-medium text-white",
        )}
      >
        {label}
      </span>
    </button>
  );
}

function PresetNotice({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-16 items-center justify-center gap-2 rounded-lg bg-muted/40 text-xs text-muted-foreground">
      {children}
    </div>
  );
}

export function ColorLutPresetPicker({
  tool,
  videoRef,
  imageUrl,
  liveThumbs = true,
}: {
  tool: ColorLutTool;
  videoRef?: RefObject<HTMLVideoElement | null>;
  imageUrl?: string;
  liveThumbs?: boolean;
}) {
  const t = useTranslations("flow");
  const locale = useLocale();
  const stripRef = useRef<HTMLDivElement>(null);
  const [stripAtEnd, setStripAtEnd] = useState(true);
  const registerThumb = useColorLutLiveThumbs({
    enabled: liveThumbs && tool.presetsStatus === "ready" && tool.inlinePresets.length > 0,
    presets: tool.inlinePresets,
    kind: tool.kind,
    imageUrl,
    videoRef,
    selectedPresetId: tool.selectedPresetId,
  });

  useEffect(() => {
    const node = stripRef.current;
    if (!node) return;
    const syncEnd = () => {
      setStripAtEnd(node.scrollLeft + node.clientWidth >= node.scrollWidth - 4);
    };
    let target = node.scrollLeft;
    let pending = 0;
    let frame = 0;
    const glideStrip = () => {
      const max = Math.max(0, node.scrollWidth - node.clientWidth);
      if (max <= 0) {
        pending = 0;
        frame = 0;
        return;
      }
      target = Math.min(max, Math.max(0, target + pending));
      pending = 0;
      const diff = target - node.scrollLeft;
      if (Math.abs(diff) < 0.5) {
        node.scrollLeft = target;
        frame = 0;
        return;
      }
      // 设计图用 scrollBy smooth。面板有 transform，浏览器会忽略它，所以按帧把剩余距离补上。
      node.scrollLeft += diff * 0.35;
      frame = window.requestAnimationFrame(glideStrip);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const absX = Math.abs(event.deltaX);
      const absY = Math.abs(event.deltaY);
      if (absX < 0.5 && absY < 0.5) return;
      event.preventDefault();
      event.stopPropagation();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientWidth : 1;
      pending += (event.deltaX + event.deltaY) * scale;
      if (!frame) frame = window.requestAnimationFrame(glideStrip);
    };
    syncEnd();
    node.addEventListener("scroll", syncEnd, { passive: true });
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.cancelAnimationFrame(frame);
      node.removeEventListener("scroll", syncEnd);
      node.removeEventListener("wheel", onWheel);
    };
  }, [tool.presetsStatus, tool.inlinePresets.length]);

  return (
    <div className="flex flex-col gap-3">
      {tool.presetsStatus === "error" ? (
        <PresetNotice>
          <span>{t("colorLut.loadFailed")}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 px-2 text-xs"
            onClick={tool.retryPresets}
            disabled={tool.isSubmitting}
          >
            {t("colorLut.retry")}
          </Button>
        </PresetNotice>
      ) : tool.presetsStatus === "ready" && tool.presets.length === 0 ? (
        <PresetNotice>
          <Palette className="size-4" />
          <span>{t("colorLut.empty")}</span>
        </PresetNotice>
      ) : (
        <div
          ref={stripRef}
          className={cn(
            "scrollbar-hide -mx-0.5 flex gap-2.5 overflow-x-auto px-0.5 pb-0.5 pt-1",
            !stripAtEnd &&
              "[mask-image:linear-gradient(90deg,#000_calc(100%-40px),transparent)]",
          )}
        >
          <PresetTile
            label={t("colorLut.none")}
            selected={tool.selectedPresetId === null}
            disabled={tool.isSubmitting}
            onSelect={() => tool.selectPreset(null)}
          >
            <span className="relative flex size-full items-center justify-center bg-muted">
              <Ban className="size-4 text-muted-foreground" />
              {liveThumbs && (
                <canvas
                  ref={(node) => registerThumb(COLOR_LUT_NONE_THUMB_ID, node)}
                  aria-hidden="true"
                  className="absolute inset-0 size-full object-cover"
                />
              )}
            </span>
          </PresetTile>

          {tool.presetsStatus === "loading" &&
            Array.from({ length: 4 }, (_, index) => (
              <span key={index} className="flex w-32 shrink-0 flex-col items-center gap-2">
                <Skeleton className="h-[74px] w-full rounded-[11px]" />
                <Skeleton className="h-3 w-12" />
              </span>
            ))}

          {tool.inlinePresets.map((preset) => (
            <PresetTile
              key={preset.id}
              label={resolveColorLutName(preset, locale)}
              selected={tool.selectedPresetId === preset.id}
              disabled={tool.isSubmitting}
              onSelect={() => tool.selectPreset(preset.id)}
            >
              {liveThumbs && (
                <canvas
                  ref={(node) => registerThumb(preset.id, node)}
                  aria-hidden="true"
                  className="absolute inset-0 size-full object-cover"
                />
              )}
              {tool.loadingPresetId === preset.id && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                  <Loader2 className="size-4 animate-spin text-white" />
                </span>
              )}
            </PresetTile>
          ))}
        </div>
      )}
    </div>
  );
}

export function ColorLutIntensity({ tool }: { tool: ColorLutTool }) {
  const t = useTranslations("flow");
  const percent = Math.round(tool.intensity * 100);
  const locked = !tool.selectedPreset || tool.isSubmitting;

  const animateIntensityToFull = () => {
    tool.animateIntensity(1);
  };

  return (
    <div
      className={cn(
        "mt-4 flex items-center gap-4 px-0.5 transition-opacity",
        !tool.selectedPreset && "pointer-events-none opacity-30",
      )}
      title={tool.selectedPreset ? t("colorLut.intensityReset") : undefined}
      onDoubleClick={() => {
        if (locked) return;
        animateIntensityToFull();
      }}
    >
      <span className="shrink-0 text-xs text-[#8a8c93]">{t("colorLut.intensity")}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        aria-label={t("colorLut.intensity")}
        disabled={locked}
        style={{ ["--v" as string]: `${percent}%` }}
        className="h-[18px] min-w-0 flex-1 cursor-pointer appearance-none bg-transparent accent-white [--track:linear-gradient(90deg,#ececee_var(--v),#2a2a2e_var(--v))] focus:outline-none [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded-sm [&::-webkit-slider-runnable-track]:bg-[image:var(--track)] [&::-webkit-slider-thumb]:mt-[-5.5px] [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_2px_6px_rgba(0,0,0,0.6)] hover:[&::-webkit-slider-thumb]:scale-110 active:[&::-webkit-slider-thumb]:scale-125"
        onChange={(event) => tool.setIntensity(Number(event.target.value) / 100)}
        onDoubleClick={(event) => {
          event.preventDefault();
          if (locked) return;
          animateIntensityToFull();
        }}
        onPointerDown={(event) => event.stopPropagation()}
      />
      <span className="w-7 shrink-0 text-right font-sans text-xs font-medium tabular-nums text-white">
        {percent}
      </span>
    </div>
  );
}
