"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";

import { useMemo, useCallback, useState } from "react";
import { useStore } from "@xyflow/react";
import {
  ChevronDown,
  Plus,
  Settings2,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import { Input } from "@canvas/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@canvas/components/ui/popover";
import { Slider } from "@canvas/components/ui/slider";
import { useCloseOverlaysOnViewportMove } from "@canvas/hooks/flow/useCloseOverlaysOnViewportMove";
import {
  MAX_SUBTITLE_ERASE_REGIONS,
  createNextSubtitleEraseTimeSegment,
  formatSubtitleEraseDurationLabel,
  parseSubtitleEraseTimeInput,
  resolveSubtitleEraseRegionCountLabel,
  resolveSubtitleEraseRegionHint,
  resolveSubtitleEraseSubmitBlockReason,
  resolveSubtitleEraseTimeButtonLabel,
  resolveSubtitleEraseTimeFilter,
  resolveSubtitleEraseToolbarFollowStyle,
  shouldShowSubtitleEraseAdvanced,
  type SubtitleEraseDraft,
  type SubtitleEraseMode,
  type SubtitleEraseOutputMode,
  type SubtitleEraseTimeFilter,
  type SubtitleEraseTimeMode,
  type SubtitleEraseTimeSegment,
} from "@canvas/lib/flow/subtitleErase";

const MODE_OPTIONS: Array<{
  value: SubtitleEraseMode;
  labelKey: string;
  descriptionKey: string;
}> = [
  {
    value: "Subtitle",
    labelKey: "erase.subtitle",
    descriptionKey: "erase.subtitleBody",
  },
  {
    value: "Text",
    labelKey: "erase.text",
    descriptionKey: "erase.textBody",
  },
];

const OUTPUT_LABELS: Record<SubtitleEraseOutputMode, string> = {
  Quality: "erase.quality",
  Size: "erase.size",
};

const TIME_MODE_LABELS: Record<SubtitleEraseTimeMode, string> = {
  selected: "erase.selected",
  skip: "erase.skip",
};

const TIME_MODE_HINTS: Record<"all" | SubtitleEraseTimeMode, string> = {
  all: "erase.allHint",
  selected: "erase.selectedHint",
  skip: "erase.skipHint",
};

const RATIO_FIELDS = [
  {
    key: "minTextHeightRatio",
    labelKey: "erase.minHeight",
    hintKey: "erase.minHint",
  },
  {
    key: "maxTextHeightRatio",
    labelKey: "erase.maxHeight",
    hintKey: "erase.maxHint",
  },
  {
    key: "centerOffsetRatio",
    labelKey: "erase.offset",
    hintKey: "erase.offsetHint",
  },
] as const;

export function SubtitleEraseTimeRangeFields({
  duration,
  timeFilter,
  disabled,
  nextSegment,
  activeTimeMode,
  onTimeModeChange,
  onSegmentChange,
  onAddSegment,
  onRemoveSegment,
}: {
  duration: number;
  timeFilter?: SubtitleEraseTimeFilter;
  disabled: boolean;
  nextSegment: SubtitleEraseTimeSegment | null;
  activeTimeMode: "all" | SubtitleEraseTimeMode;
  onTimeModeChange: (mode: SubtitleEraseTimeMode | "all") => void;
  onSegmentChange: (index: number, patch: { startTime?: number; endTime?: number }) => void;
  onAddSegment: () => void;
  onRemoveSegment: (index: number) => void;
}) {
  const t = useTranslations("flow");
  return (
    <>
      <div className="space-y-1.5">
        <p className="text-xs font-medium">{t("erase.range")}</p>
        <div className="flex flex-wrap gap-1">
          {(["all", "selected", "skip"] as const).map((mode) => {
            const active = mode === "all" ? !timeFilter : timeFilter?.mode === mode;
            return (
              <Button
                key={mode}
                type="button"
                variant={active ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs"
                disabled={disabled}
                onClick={() => onTimeModeChange(mode)}
              >
                {mode === "all" ? t("erase.whole") : t(TIME_MODE_LABELS[mode])}
              </Button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">{t(TIME_MODE_HINTS[activeTimeMode])}</p>
      </div>

      {timeFilter ? (
        <div className="space-y-2">
          {timeFilter.segments.map((segment, index) => (
            <div key={`segment-${index}`} className="flex items-center gap-1.5">
              <Input
                type="number"
                min={0}
                max={duration}
                step={0.1}
                value={segment.startTime}
                disabled={disabled}
                onChange={(event) => {
                  const next = parseSubtitleEraseTimeInput(event.target.value);
                  if (next === null) return;
                  onSegmentChange(index, { startTime: next });
                }}
                className="h-8 text-xs"
                aria-label={t("erase.startSec", { index: index + 1 })}
              />
              <span className="text-xs text-muted-foreground">{t("erase.seconds")}</span>
              <span className="text-xs text-muted-foreground">-</span>
              <Input
                type="number"
                min={0}
                max={duration}
                step={0.1}
                value={segment.endTime}
                disabled={disabled}
                onChange={(event) => {
                  const next = parseSubtitleEraseTimeInput(event.target.value);
                  if (next === null) return;
                  onSegmentChange(index, { endTime: next });
                }}
                className="h-8 text-xs"
                aria-label={t("erase.endSec", { index: index + 1 })}
              />
              <span className="text-xs text-muted-foreground">{t("erase.seconds")}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                disabled={disabled}
                onClick={() => onRemoveSegment(index)}
                aria-label={t("erase.deleteRange", { index: index + 1 })}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            className="h-7 w-full px-2 text-xs"
            onClick={onAddSegment}
            disabled={disabled || !nextSegment}
          >
            {t("erase.addRange")}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("erase.wholeDuration", { duration: formatSubtitleEraseDurationLabel(duration) })}
        </p>
      )}
    </>
  );
}

interface SubtitleEraseToolbarProps {
  nodeName: string;
  draft: SubtitleEraseDraft;
  duration: number;
  selectedRegionIndex: number | null;
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  isSubmitting: boolean;
  onDraftChange: (draft: SubtitleEraseDraft) => void;
  onAddRegion: () => void;
  onDeleteSelectedRegion: () => void;
  onClearRegions: () => void;
  onSubmit: () => void | Promise<void>;
  onClose: () => void;
}

/**
 * 字幕擦除工具栏：与 HD 增强相同，挂在节点内 `absolute top-full mt-4` 跟随。
 * 用 scale(1/zoom) 保持字号；提交使用操作区同款 FlowSubmitPill。
 */
export function SubtitleEraseToolbar({
  nodeName,
  draft,
  duration,
  selectedRegionIndex,
  estimatedCreditsCents,
  pricingPending,
  pricingError,
  isSubmitting,
  onDraftChange,
  onAddRegion,
  onDeleteSelectedRegion,
  onClearRegions,
  onSubmit,
  onClose,
}: SubtitleEraseToolbarProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const zoom = useStore((s) => s.transform[2] || 1);
  const followStyle = resolveSubtitleEraseToolbarFollowStyle(zoom);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [outputOpen, setOutputOpen] = useState(false);
  useCloseOverlaysOnViewportMove(
    useCallback(() => {
      setModeMenuOpen(false);
      setTimeOpen(false);
      setAdvancedOpen(false);
      setOutputOpen(false);
    }, []),
  );

  const regionCount = draft.eraseRatioLocations.length;
  const timeFilter = draft.timeSegmentFilter;
  const formBlockReason = resolveSubtitleEraseSubmitBlockReason({
    isSubmitting: false,
    draft,
    duration,
    estimatedCreditsCents,
    pricingPending,
    pricingError,
    t: tTools,
  });
  const nextSegment = createNextSubtitleEraseTimeSegment(timeFilter?.segments ?? [], duration);
  const showAdvanced = shouldShowSubtitleEraseAdvanced(draft.mode);
  const regionHint = resolveSubtitleEraseRegionHint(draft.mode, regionCount, tTools);
  const currentMode = MODE_OPTIONS.find((option) => option.value === draft.mode);
  const activeTimeMode: "all" | SubtitleEraseTimeMode = timeFilter?.mode ?? "all";

  const setTimeMode = (mode: SubtitleEraseTimeMode | "all") => {
    onDraftChange({
      ...draft,
      timeSegmentFilter: resolveSubtitleEraseTimeFilter(mode, timeFilter, duration),
    });
  };

  const updateSegment = (index: number, patch: { startTime?: number; endTime?: number }) => {
    if (!timeFilter) return;
    onDraftChange({
      ...draft,
      timeSegmentFilter: {
        ...timeFilter,
        segments: timeFilter.segments.map((segment, i) =>
          i === index ? { ...segment, ...patch } : segment,
        ),
      },
    });
  };

  const addSegment = () => {
    const next = createNextSubtitleEraseTimeSegment(timeFilter?.segments ?? [], duration);
    if (!next) return;
    onDraftChange({
      ...draft,
      timeSegmentFilter: {
        mode: timeFilter?.mode ?? "selected",
        segments: [...(timeFilter?.segments ?? []), next],
      },
    });
  };

  const removeSegment = (index: number) => {
    if (!timeFilter) return;
    const segments = timeFilter.segments.filter((_, i) => i !== index);
    onDraftChange({
      ...draft,
      timeSegmentFilter: segments.length > 0 ? { ...timeFilter, segments } : undefined,
    });
  };

  return (
    <div
      role="toolbar"
      aria-label={t("erase.toolbar")}
      className="pointer-events-auto absolute left-1/2 top-full z-50 flex items-center gap-1 rounded-md border border-border/60 bg-background/95 px-2 py-1.5 whitespace-nowrap shadow-lg backdrop-blur-sm"
      style={{
        zIndex: 1200,
        marginTop: belowNodeAnchorMargin("1rem"),
        transform: followStyle.transform,
        transformOrigin: followStyle.transformOrigin,
      }}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={onClose}
        disabled={isSubmitting}
        title={t("erase.close")}
        aria-label={t("erase.close")}
      >
        <X className="h-4 w-4" />
      </Button>

      <span className="max-w-32 truncate px-1 text-xs text-muted-foreground">{nodeName}</span>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <DropdownMenu open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-8 min-w-20 shrink-0 justify-between gap-1 px-2 text-xs"
            disabled={isSubmitting}
            title={currentMode ? t(currentMode.descriptionKey) : undefined}
          >
            <span className="whitespace-nowrap">{currentMode ? t(currentMode.labelKey) : t("erase.subtitle")}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {MODE_OPTIONS.map((option) => (
            <DropdownMenuItem
              key={option.value}
              disabled={isSubmitting}
              onClick={() => onDraftChange({ ...draft, mode: option.value })}
              className={`flex-col items-start gap-0.5 ${draft.mode === option.value ? "bg-accent" : ""}`}
            >
              <span>{t(option.labelKey)}</span>
              <span className="text-muted-foreground text-xs whitespace-normal">
                {t(option.descriptionKey)}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <span
        className="px-1 text-xs text-muted-foreground"
        title={regionHint ?? t("erase.maxRegions", { count: MAX_SUBTITLE_ERASE_REGIONS })}
        aria-label={regionHint ?? t("erase.regionCount", { count: regionCount, max: MAX_SUBTITLE_ERASE_REGIONS })}
      >
        {resolveSubtitleEraseRegionCountLabel(regionCount, tTools)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={onAddRegion}
        disabled={isSubmitting || regionCount >= MAX_SUBTITLE_ERASE_REGIONS}
        title={t("erase.addRegion")}
        aria-label={t("erase.addRegion")}
      >
        <Plus className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={onDeleteSelectedRegion}
        disabled={isSubmitting || selectedRegionIndex === null}
        title={t("erase.deleteRegion")}
        aria-label={t("erase.deleteRegion")}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="h-8 shrink-0 px-2 text-xs"
        onClick={onClearRegions}
        disabled={isSubmitting || regionCount === 0}
      >
        {t("erase.clear")}
      </Button>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <Popover open={timeOpen} onOpenChange={setTimeOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-8 shrink-0 gap-1.5 px-2 text-xs"
            disabled={isSubmitting}
          >
            <Timer className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">
              {resolveSubtitleEraseTimeButtonLabel(timeFilter, tTools)}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="center" side="top" className="w-80 space-y-3">
          <SubtitleEraseTimeRangeFields
            duration={duration}
            timeFilter={timeFilter}
            disabled={isSubmitting}
            nextSegment={nextSegment}
            activeTimeMode={activeTimeMode}
            onTimeModeChange={setTimeMode}
            onSegmentChange={updateSegment}
            onAddSegment={addSegment}
            onRemoveSegment={removeSegment}
          />
        </PopoverContent>
      </Popover>

      {showAdvanced ? (
        <Popover open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="h-8 shrink-0 gap-1.5 px-2 text-xs"
              disabled={isSubmitting}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">{t("erase.advanced")}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="center" side="top" className="w-80 space-y-3">
            <p className="text-xs font-medium">{t("erase.threshold")}</p>
            <p className="text-xs text-muted-foreground">{t("erase.thresholdHint")}</p>
            {RATIO_FIELDS.map(({ key, labelKey, hintKey }) => (
              <div key={key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span>{t(labelKey)}</span>
                  <span className="text-muted-foreground">
                    {draft.subtitleFilter[key].toFixed(2)}
                  </span>
                </div>
                <Slider
                  min={0}
                  max={1}
                  step={0.01}
                  value={[draft.subtitleFilter[key]]}
                  disabled={isSubmitting}
                  onValueChange={([next]) =>
                    onDraftChange({
                      ...draft,
                      subtitleFilter: { ...draft.subtitleFilter, [key]: next },
                    })
                  }
                  aria-label={t(labelKey)}
                />
                <p className="text-xs text-muted-foreground">{t(hintKey)}</p>
              </div>
            ))}
          </PopoverContent>
        </Popover>
      ) : null}

      <DropdownMenu open={outputOpen} onOpenChange={setOutputOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-8 min-w-24 shrink-0 justify-between gap-1 px-2 text-xs"
            disabled={isSubmitting}
          >
            <span className="whitespace-nowrap">{t(OUTPUT_LABELS[draft.outputEncodeMode])}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-28">
          {(Object.keys(OUTPUT_LABELS) as SubtitleEraseOutputMode[]).map((mode) => (
            <DropdownMenuItem
              key={mode}
              disabled={isSubmitting}
              onClick={() => onDraftChange({ ...draft, outputEncodeMode: mode })}
              className={draft.outputEncodeMode === mode ? "bg-accent" : ""}
            >
              {t(OUTPUT_LABELS[mode])}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <FlowSubmitPill
        loading={isSubmitting}
        disabled={Boolean(formBlockReason)}
        onSubmit={onSubmit}
        submitTitle={formBlockReason ?? t("erase.start")}
        busyTitle={t("erase.busy")}
      />
    </div>
  );
}
