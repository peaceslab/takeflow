"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useState, type ReactNode } from "react";
import { useStore } from "@xyflow/react";
import { X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Card } from "@canvas/components/ui/card";
import { Input } from "@canvas/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@canvas/components/ui/select";
import { Skeleton } from "@canvas/components/ui/skeleton";
import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import {
  HorizontalChipScroller,
  horizontalChipClassName,
} from "@canvas/components/flow/HorizontalChipScroller";
import { useCloseOverlaysOnViewportMove } from "@canvas/hooks/flow/useCloseOverlaysOnViewportMove";
import { resolveCanvasNodeFollowStyle } from "@canvas/lib/flow/canvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import {
  applyVideoEnhanceResolutionTab,
  applyVideoEnhanceToolVersion,
  resolveVideoEnhanceFpsPresetDisabled,
  resolveVideoEnhanceInputLimitMessage,
  resolveVideoEnhanceResolutionPresetDisabled,
  resolveVideoEnhanceSubmitBlockReason,
  type VideoEnhanceBitDepth,
  type VideoEnhanceBitrateLevel,
  type VideoEnhanceDraft,
  type VideoEnhanceFpsPreset,
  type VideoEnhanceFpsProbeStatus,
  type VideoEnhanceResolutionPreset,
  type VideoEnhanceScene,
  type VideoEnhanceStyle,
  type VideoEnhanceToolVersion,
} from "@canvas/lib/flow/videoEnhance";
import { cn } from "@canvas/lib/utils";

export type { VideoEnhanceFpsProbeStatus };

export type VideoEnhancePanelProps = {
  open: boolean;
  draft: VideoEnhanceDraft;
  sourceWidth: number;
  sourceHeight: number;
  sourceDuration: number;
  sourceFps: number | null;
  fpsProbeStatus: VideoEnhanceFpsProbeStatus;
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  loading?: boolean;
  onDraftChange: (draft: VideoEnhanceDraft) => void;
  onSubmit: () => void | Promise<void>;
  onClose: () => void;
};

const VERSION_OPTIONS: Array<{ value: VideoEnhanceToolVersion; labelKey: string }> = [
  { value: "standard", labelKey: "enhance.standard" },
  { value: "professional", labelKey: "enhance.professional" },
];

const SCENE_OPTIONS: Array<{ value: VideoEnhanceScene; labelKey: string }> = [
  { value: "common", labelKey: "enhance.common" },
  { value: "ugc", labelKey: "enhance.ugc" },
  { value: "short_series", labelKey: "enhance.shortSeries" },
  { value: "aigc", labelKey: "enhance.aigc" },
  { value: "old_film", labelKey: "enhance.oldFilm" },
];

const STYLE_OPTIONS: Array<{ value: VideoEnhanceStyle; labelKey: string }> = [
  { value: "hd", labelKey: "enhance.hd" },
  { value: "natural", labelKey: "enhance.natural" },
];

const RESOLUTION_PRESETS: Array<{ value: VideoEnhanceResolutionPreset; label?: string; labelKey?: string }> = [
  { value: "keep", labelKey: "enhance.keep" },
  { value: "720p", label: "720p" },
  { value: "1080p", label: "1080p" },
  { value: "2k", label: "2K" },
  { value: "4k", label: "4K" },
  { value: "8k", label: "8K" },
];

const FPS_PRESETS: Array<{ value: VideoEnhanceFpsPreset; label?: string; labelKey?: string }> = [
  { value: "keep", labelKey: "enhance.keep" },
  { value: 24, label: "24" },
  { value: 25, label: "25" },
  { value: 30, label: "30" },
  { value: 50, label: "50" },
  { value: 60, label: "60" },
  { value: 120, label: "120" },
];

const BITRATE_LEVELS: Array<{ value: VideoEnhanceBitrateLevel; labelKey: string }> = [
  { value: "low", labelKey: "enhance.low" },
  { value: "medium", labelKey: "enhance.medium" },
  { value: "high", labelKey: "enhance.high" },
];

const BIT_DEPTHS: VideoEnhanceBitDepth[] = [8, 10, 12, 16];

const BIT_DEPTH_16_MAX_DURATION_SEC = 40;


function optionText(
  option: { label?: string; labelKey?: string },
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  return option.labelKey ? t(option.labelKey) : option.label ?? "";
}

function resolveKnownSourceFps(
  status: VideoEnhanceFpsProbeStatus,
  sourceFps: number | null,
): number | null {
  if (status === "failed" || status === "loading") {
    return null;
  }
  if (typeof sourceFps !== "number" || !Number.isFinite(sourceFps) || !(sourceFps > 0)) {
    return null;
  }
  return sourceFps;
}

function isFpsOverFourTimesSource(
  preset: VideoEnhanceFpsPreset,
  sourceFps: number | null,
): boolean {
  if (preset === "keep" || sourceFps == null || !(sourceFps > 0)) {
    return false;
  }
  return preset > sourceFps * 4;
}

function parseOptionalInt(raw: string): number | undefined {
  if (raw === "") return undefined;
  const next = Number.parseInt(raw, 10);
  return Number.isFinite(next) ? next : undefined;
}

function ChoiceButton({
  active,
  disabled,
  onClick,
  ariaLabel,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn(
        "h-8 text-xs",
        active && "bg-accent text-accent-foreground hover:bg-accent",
      )}
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {children}
    </Button>
  );
}

function OptionChipRow<T extends string | number>({
  options,
  activeValue,
  disabled,
  isOptionDisabled,
  ariaPrefix,
  onSelect,
}: {
  options: Array<{ value: T; label?: string; labelKey?: string }>;
  activeValue: T;
  disabled?: boolean;
  isOptionDisabled?: (value: T) => boolean;
  ariaPrefix: string;
  onSelect: (value: T) => void;
}) {
  const t = useTranslations("flow");
  return (
    <HorizontalChipScroller activeKey={String(activeValue)}>
      {options.map((option) => {
        const active = option.value === activeValue;
        return (
          <button
            key={String(option.value)}
            type="button"
            data-chip-key={String(option.value)}
            aria-pressed={active}
            aria-label={`${ariaPrefix} ${optionText(option, t)}`}
            disabled={Boolean(disabled || isOptionDisabled?.(option.value))}
            className={cn(
              horizontalChipClassName,
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
            onClick={() => onSelect(option.value)}
          >
            {optionText(option, t)}
          </button>
        );
      })}
    </HorizontalChipScroller>
  );
}

export function VideoEnhancePanel({
  open,
  draft,
  sourceWidth,
  sourceHeight,
  sourceDuration,
  sourceFps,
  fpsProbeStatus,
  estimatedCreditsCents,
  pricingPending,
  pricingError,
  loading = false,
  onDraftChange,
  onSubmit,
  onClose,
}: VideoEnhancePanelProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const zoom = useStore((s) => s.transform[2] || 1);
  const followStyle = resolveCanvasNodeFollowStyle(zoom);
  const [sceneOpen, setSceneOpen] = useState(false);
  useCloseOverlaysOnViewportMove(
    useCallback(() => {
      setSceneOpen(false);
    }, []),
  );

  const knownSourceFps = resolveKnownSourceFps(fpsProbeStatus, sourceFps);
  const source = {
    width: sourceWidth,
    height: sourceHeight,
    duration: sourceDuration,
    fps: knownSourceFps,
  };
  const sourceShortEdge = Math.min(sourceWidth, sourceHeight);
  const inputLimitMessage = resolveVideoEnhanceInputLimitMessage(sourceWidth, sourceHeight, tTools);
  const blockReason = resolveVideoEnhanceSubmitBlockReason({
    draft,
    source,
    estimatedCreditsCents,
    pricingPending,
    pricingError,
    fpsProbeStatus,
    t: tTools,
  });
  const bitrateLocked = draft.toolVersion === "professional" && draft.bitDepth === 16;
  const bitDepth16Disabled =
    !Number.isFinite(sourceDuration) || sourceDuration > BIT_DEPTH_16_MAX_DURATION_SEC;
  const showFpsLoading = fpsProbeStatus === "loading";
  const fpsPresets =
    knownSourceFps == null
      ? FPS_PRESETS.filter((option) => option.value === "keep")
      : FPS_PRESETS;
  const showFpsOvershoot = isFpsOverFourTimesSource(draft.fpsPreset, knownSourceFps);

  if (!open) return null;

  // 跟随样式禁止 CSS transition：scale(1/zoom) 必须与视口同步，否则缩放会闪缩。
  return (
    <Card
      aria-label={t("enhance.label")}
      className="pointer-events-auto absolute left-1/2 top-full flex min-w-100 w-auto flex-col gap-3 p-3 shadow-lg"
      style={{
        zIndex: 1200,
        marginTop: belowNodeAnchorMargin("1rem"),
        transform: followStyle.transform,
        transformOrigin: followStyle.transformOrigin,
      }}
    >
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">{t("enhance.label")}</h4>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          onClick={onClose}
          disabled={loading}
          aria-label={t("enhance.close")}
        >
          <X />
        </Button>
      </div>

      {inputLimitMessage ? (
        <p className="text-xs text-muted-foreground">{inputLimitMessage}</p>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">{t("enhance.version")}</p>
          <div className="grid grid-cols-2 gap-1">
            {VERSION_OPTIONS.map((option) => (
              <ChoiceButton
                key={option.value}
                active={draft.toolVersion === option.value}
                disabled={loading}
                ariaLabel={optionText(option, t)}
                onClick={() =>
                  onDraftChange(applyVideoEnhanceToolVersion(draft, option.value))
                }
              >
                {optionText(option, t)}
              </ChoiceButton>
            ))}
          </div>
        </div>

        {draft.toolVersion === "standard" ? (
          <div className="flex flex-col gap-1">
            <p className="text-xs text-muted-foreground">{t("enhance.scene")}</p>
            <Select
              value={draft.scene ?? "common"}
              open={sceneOpen}
              onOpenChange={setSceneOpen}
              disabled={loading}
              onValueChange={(value) =>
                onDraftChange({ ...draft, scene: value as VideoEnhanceScene })
              }
            >
              <SelectTrigger className="h-8 w-full text-xs">
                <SelectValue placeholder={t("enhance.pickScene")} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SCENE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {optionText(option, t)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">{t("enhance.style")}</p>
          <div className="grid grid-cols-2 gap-1">
            {STYLE_OPTIONS.map((option) => (
              <ChoiceButton
                key={option.value}
                active={draft.enhanceStyle === option.value}
                disabled={loading}
                ariaLabel={t("enhance.styleOf", { label: optionText(option, t) })}
                onClick={() => onDraftChange({ ...draft, enhanceStyle: option.value })}
              >
                {optionText(option, t)}
              </ChoiceButton>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">{t("enhance.resolution")}</p>
          <div className="grid grid-cols-2 gap-1">
            <ChoiceButton
              active={draft.resolutionTab === "preset"}
              disabled={loading}
              ariaLabel={t("enhance.standardTier")}
              onClick={() =>
                onDraftChange(applyVideoEnhanceResolutionTab(draft, "preset"))
              }
            >
              {t("enhance.standardTier")}
            </ChoiceButton>
            <ChoiceButton
              active={draft.resolutionTab === "limit"}
              disabled={loading}
              ariaLabel={t("enhance.byShort")}
              onClick={() =>
                onDraftChange(applyVideoEnhanceResolutionTab(draft, "limit"))
              }
            >
              {t("enhance.byShort")}
            </ChoiceButton>
          </div>
          {draft.resolutionTab === "preset" ? (
            <OptionChipRow
              options={RESOLUTION_PRESETS}
              activeValue={draft.resolutionPreset}
              disabled={loading}
              isOptionDisabled={(value) =>
                resolveVideoEnhanceResolutionPresetDisabled(value, sourceShortEdge)
              }
              ariaPrefix={t("enhance.resolution")}
              onSelect={(value) =>
                onDraftChange({ ...draft, resolutionPreset: value })
              }
            />
          ) : (
            <>
              <Input
                type="number"
                min={128}
                max={4320}
                value={draft.resolutionLimit ?? ""}
                disabled={loading}
                onChange={(event) => {
                  const next = parseOptionalInt(event.target.value);
                  if (event.target.value !== "" && next === undefined) return;
                  onDraftChange({ ...draft, resolutionLimit: next });
                }}
                className="h-8 text-xs"
                aria-label={t("enhance.shortEdge")}
              />
              {typeof draft.resolutionLimit === "number" &&
              draft.resolutionLimit < sourceShortEdge ? (
                <p className="text-xs text-muted-foreground">{t("enhance.shortEdgeMin")}</p>
              ) : (
                <p className="text-xs text-muted-foreground">{t("enhance.shortEdgeHint")}</p>
              )}
            </>
          )}
        </div>

        <div className="flex flex-col gap-1" aria-label={t("enhance.fps")}>
          <p className="text-xs text-muted-foreground">{t("enhance.fps")}</p>
          {showFpsLoading ? (
            <div className="flex flex-col gap-1.5" aria-busy="true">
              <Skeleton className="h-8 w-full" />
              <p className="text-xs text-muted-foreground">{t("enhance.readingFps")}</p>
            </div>
          ) : (
            <OptionChipRow
              options={fpsPresets}
              activeValue={draft.fpsPreset}
              disabled={loading}
              isOptionDisabled={(value) =>
                resolveVideoEnhanceFpsPresetDisabled(value, knownSourceFps)
              }
              ariaPrefix={t("enhance.fps")}
              onSelect={(value) => onDraftChange({ ...draft, fpsPreset: value })}
            />
          )}
          {showFpsOvershoot && !showFpsLoading ? (
            <p className="text-xs text-muted-foreground">
              {t("enhance.fpsWarn")}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">{t("enhance.bitrate")}</p>
          <div className="grid grid-cols-2 gap-1">
            <ChoiceButton
              active={draft.bitrateTab === "level"}
              disabled={loading || bitrateLocked}
              ariaLabel={t("enhance.tier")}
              onClick={() => onDraftChange({ ...draft, bitrateTab: "level" })}
            >
              {t("enhance.tier")}
            </ChoiceButton>
            <ChoiceButton
              active={draft.bitrateTab === "exact"}
              disabled={loading || bitrateLocked}
              ariaLabel={t("enhance.exactKbps")}
              onClick={() => onDraftChange({ ...draft, bitrateTab: "exact" })}
            >
              {t("enhance.exactKbps")}
            </ChoiceButton>
          </div>
          {draft.bitrateTab === "level" ? (
            <div className="grid grid-cols-3 gap-1">
              {BITRATE_LEVELS.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={draft.bitrateLevel === option.value}
                  disabled={loading || bitrateLocked}
                  ariaLabel={t("enhance.bitrateOf", { value: option.value })}
                  onClick={() =>
                    onDraftChange({ ...draft, bitrateLevel: option.value })
                  }
                >
                  {optionText(option, t)}
                </ChoiceButton>
              ))}
            </div>
          ) : (
            <Input
              type="number"
              min={10}
              max={150000}
              value={draft.bitrate ?? ""}
              disabled={loading || bitrateLocked}
              onChange={(event) => {
                const next = parseOptionalInt(event.target.value);
                if (event.target.value !== "" && next === undefined) return;
                onDraftChange({ ...draft, bitrate: next });
              }}
              className="h-8 text-xs"
              aria-label={t("enhance.exactBitrate")}
            />
          )}
          {bitrateLocked ? (
            <p className="text-xs text-muted-foreground">{t("enhance.bit16")}</p>
          ) : null}
        </div>

        {draft.toolVersion === "professional" ? (
          <div className="flex flex-col gap-1">
            <p className="text-xs text-muted-foreground">{t("enhance.depth")}</p>
            <div className="grid grid-cols-4 gap-1">
              {BIT_DEPTHS.map((depth) => (
                <ChoiceButton
                  key={depth}
                  active={draft.bitDepth === depth}
                  disabled={loading || (depth === 16 && bitDepth16Disabled)}
                  ariaLabel={t("enhance.depthOf", { depth })}
                  onClick={() => onDraftChange({ ...draft, bitDepth: depth })}
                >
                  {depth}
                </ChoiceButton>
              ))}
            </div>
            {bitDepth16Disabled ? (
              <p className="text-xs text-muted-foreground">
                {t("enhance.bit16Limit", { seconds: BIT_DEPTH_16_MAX_DURATION_SEC })}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex justify-end">
          <FlowSubmitPill
            loading={loading}
            disabled={blockReason !== null || loading}
            onSubmit={onSubmit}
            submitTitle={t("enhance.start")}
            busyTitle={t("enhance.busy")}
          />
        </div>
      </div>
    </Card>
  );
}
