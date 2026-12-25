"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useRef } from "react";
import { useStore } from "@xyflow/react";
import { X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Card } from "@canvas/components/ui/card";
import { Input } from "@canvas/components/ui/input";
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
  VIDEO_INTERPOLATION_FPS_CHIPS,
  clampInterpolationFps,
  isFpsOverFourTimesSource,
  isInterpolationChipDisabled,
  resolveVideoInterpolationBlockMessage,
  resolveVideoInterpolationSubmitBlockReason,
  type VideoInterpolationDraft,
  type VideoInterpolationFpsProbeStatus,
} from "@canvas/lib/flow/videoInterpolation";
import { cn } from "@canvas/lib/utils";

export type VideoInterpolationPanelProps = {
  open: boolean;
  draft: VideoInterpolationDraft;
  sourceWidth: number;
  sourceHeight: number;
  sourceDuration: number;
  sourceFps: number | null;
  fpsProbeStatus: VideoInterpolationFpsProbeStatus;
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  loading?: boolean;
  onDraftChange: (draft: VideoInterpolationDraft) => void;
  onSubmit: () => void | Promise<void>;
  onClose: () => void;
};

function resolveKnownSourceFps(
  status: VideoInterpolationFpsProbeStatus,
  sourceFps: number | null,
): number | null {
  if (status === "failed" || status === "loading" || status === "idle") {
    return null;
  }
  if (typeof sourceFps !== "number" || !Number.isFinite(sourceFps) || !(sourceFps > 0)) {
    return null;
  }
  return sourceFps;
}

function parseIntegerFps(raw: string): number | null {
  const next = Number.parseInt(raw, 10);
  return Number.isFinite(next) ? next : null;
}

export function VideoInterpolationPanel({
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
}: VideoInterpolationPanelProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const zoom = useStore((s) => s.transform[2] || 1);
  const followStyle = resolveCanvasNodeFollowStyle(zoom);
  const fpsInputRef = useRef<HTMLInputElement>(null);
  const blurFpsInput = useCallback(() => {
    fpsInputRef.current?.blur();
  }, []);
  useCloseOverlaysOnViewportMove(blurFpsInput);

  const knownSourceFps = resolveKnownSourceFps(fpsProbeStatus, sourceFps);
  const source = {
    width: sourceWidth,
    height: sourceHeight,
    duration: sourceDuration,
    fps: knownSourceFps,
  };
  const blockMessage = resolveVideoInterpolationBlockMessage({
    fpsProbeStatus,
    source,
    t: tTools,
  });
  const blockReason = resolveVideoInterpolationSubmitBlockReason({
    isSubmitting: loading,
    fpsProbeStatus,
    source,
    estimatedCreditsCents,
    pricingPending,
    pricingError,
    t: tTools,
  });
  const showFpsLoading = fpsProbeStatus === "loading";
  const chipsDisabled =
    Boolean(blockMessage) || showFpsLoading || loading || knownSourceFps == null;
  const showFpsOvershoot =
    knownSourceFps != null && isFpsOverFourTimesSource(draft.targetFps, knownSourceFps);

  if (!open) return null;

  // 跟随样式禁止 CSS transition：scale(1/zoom) 必须与视口同步，否则缩放会闪缩。
  return (
    <Card
      aria-label={t("interp.label")}
      className="pointer-events-auto absolute left-1/2 top-full flex min-w-100 w-auto flex-col gap-3 p-3 shadow-lg"
      style={{
        zIndex: 1200,
        marginTop: belowNodeAnchorMargin("1rem"),
        transform: followStyle.transform,
        transformOrigin: followStyle.transformOrigin,
      }}
    >
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">{t("interp.title")}</h4>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          onClick={onClose}
          disabled={loading}
          aria-label={t("interp.close")}
        >
          <X />
        </Button>
      </div>

      {blockMessage ? (
        <p className="text-xs text-muted-foreground">{blockMessage}</p>
      ) : null}

      <div className="flex flex-col gap-2">
        <div
          className="flex flex-col gap-1"
          aria-label={t("interp.fps")}
          aria-busy={showFpsLoading}
        >
          <p className="text-xs text-muted-foreground">{t("interp.fps")}</p>
          {showFpsLoading ? (
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-8 w-full" />
              <p className="text-xs text-muted-foreground">{t("interp.reading")}</p>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <HorizontalChipScroller activeKey={String(draft.targetFps)}>
                  {VIDEO_INTERPOLATION_FPS_CHIPS.map((chip) => {
                    const active = draft.targetFps === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        data-chip-key={String(chip)}
                        aria-pressed={active}
                        aria-label={t("interp.fpsChip", { chip })}
                        disabled={
                          chipsDisabled ||
                          (knownSourceFps != null &&
                            isInterpolationChipDisabled(chip, knownSourceFps))
                        }
                        className={cn(
                          horizontalChipClassName,
                          active
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-muted",
                        )}
                        onClick={() => onDraftChange({ targetFps: chip })}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </HorizontalChipScroller>
              </div>
              <Input
                ref={fpsInputRef}
                inputMode="numeric"
                value={Number.isFinite(draft.targetFps) ? String(draft.targetFps) : ""}
                disabled={chipsDisabled}
                onChange={(event) => {
                  const next = parseIntegerFps(event.target.value);
                  if (next === null) return;
                  onDraftChange({ targetFps: next });
                }}
                onBlur={(event) => {
                  if (knownSourceFps == null) return;
                  const raw = parseIntegerFps(event.target.value);
                  if (raw === null) return;
                  onDraftChange({
                    targetFps: clampInterpolationFps(raw, knownSourceFps),
                  });
                }}
                className="h-8 w-16 text-xs"
                aria-label={t("interp.target")}
              />
            </div>
          )}
          {showFpsOvershoot && !showFpsLoading ? (
            <p className="text-xs text-muted-foreground">
              {t("interp.overLimit")}
            </p>
          ) : null}
        </div>

        <div className="flex justify-end">
          <FlowSubmitPill
            loading={loading}
            disabled={Boolean(blockReason)}
            onSubmit={onSubmit}
            submitTitle={t("interp.start")}
            busyTitle={t("interp.submitting")}
          />
        </div>
      </div>
    </Card>
  );
}
