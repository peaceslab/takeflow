"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Grid3x3, Loader2, X } from "lucide-react";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { cn } from "@canvas/lib/utils";

export const GRID_SPLIT_MAX = 8;

export type GridCropMode = {
  rows: number;
  cols: number;
};

export const DEFAULT_GRID_CROP_MODE: GridCropMode = { rows: 5, cols: 5 };

const GRID_SPLIT_PRESETS = [2, 3, 4, 5] as const;

export function clampGridSplitSize(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(GRID_SPLIT_MAX, Math.max(1, Math.round(value)));
}

export function normalizeGridCropMode(mode: GridCropMode): GridCropMode {
  return {
    rows: clampGridSplitSize(mode.rows),
    cols: clampGridSplitSize(mode.cols),
  };
}

export function canApplyGridSplit(mode: GridCropMode): boolean {
  const next = normalizeGridCropMode(mode);
  return next.rows * next.cols >= 2;
}

export function gridCellCount(mode: GridCropMode): number {
  const next = normalizeGridCropMode(mode);
  return next.rows * next.cols;
}

interface GridCropToolbarProps {
  mode: GridCropMode;
  gridReady: boolean;
  selectedCount: number;
  isProcessing: boolean;
  onClose: () => void;
  onConfirmMode: (mode: GridCropMode) => void;
  onSelectAll: () => void;
  onConfirm: () => void;
}

/**
 * 切分会话：上方提示当前网格，下方关闭 / 调整网格 / 全选 / 切分。
 */
export function GridCropToolbar({
  mode,
  gridReady,
  selectedCount,
  isProcessing,
  onClose,
  onConfirmMode,
  onSelectAll,
  onConfirm,
}: GridCropToolbarProps) {
  const t = useTranslations("flow");
  const hintFollowStyle = useCanvasNodeFollowStyle("bottom");
  const barFollowStyle = useCanvasNodeFollowStyle("top");
  const pickerRef = useRef<HTMLDivElement>(null);
  const [pickerOpen, setPickerOpen] = useState(!gridReady);
  const [hoverMode, setHoverMode] = useState<GridCropMode | null>(null);
  const preview = hoverMode ?? mode;
  const total = gridCellCount(mode);
  const allSelected = selectedCount > 0 && selectedCount === total;
  const canSplit = gridReady && selectedCount > 0 && !isProcessing;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (pickerOpen && gridReady) {
          setPickerOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gridReady, onClose, pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!pickerRef.current?.contains(event.target as Node) && gridReady) {
        setPickerOpen(false);
      }
    };
    const timer = window.setTimeout(() => {
      window.addEventListener("pointerdown", onPointerDown);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [gridReady, pickerOpen]);

  const applyPreview = (next: GridCropMode) => {
    setHoverMode(normalizeGridCropMode(next));
  };

  const confirmMode = (next: GridCropMode) => {
    const normalized = normalizeGridCropMode(next);
    if (!canApplyGridSplit(normalized)) return;
    setHoverMode(null);
    onConfirmMode(normalized);
    setPickerOpen(false);
  };

  return (
    <>
      <div
        className="nodrag nopan nowheel prevent-zoom pointer-events-none absolute bottom-full left-1/2 z-40 mb-10"
        style={hintFollowStyle}
      >
        <p className="whitespace-nowrap text-[12px] text-white/78">
          {gridReady
            ? t("grid.hint", { rows: mode.rows, cols: mode.cols })
            : t("grid.pickSize")}
        </p>
      </div>

      <div
        className="nodrag nopan nowheel prevent-zoom absolute left-1/2 top-full z-40 mt-4"
        style={barFollowStyle}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="relative flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#1c1c1e]/96 px-1.5 py-1 shadow-[0_14px_36px_rgba(0,0,0,0.48)] backdrop-blur-xl">
          <button
            type="button"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-white/72 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
            aria-label={t("grid.close")}
            disabled={isProcessing}
            onClick={onClose}
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>

          <div ref={pickerRef} className="relative">
            <button
              type="button"
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-white/82 transition-colors hover:bg-white/10 hover:text-white",
                pickerOpen && "bg-white/12 text-white",
              )}
              disabled={isProcessing}
              onClick={() => {
                if (!gridReady) {
                  setPickerOpen(true);
                  return;
                }
                setPickerOpen((open) => !open);
              }}
            >
              <Grid3x3 className="size-4" strokeWidth={1.75} />
              {t("grid.adjust")}
            </button>

            {pickerOpen ? (
              <div
                className="absolute bottom-[calc(100%+12px)] left-1/2 z-50 w-[196px] -translate-x-1/2 rounded-2xl border border-white/10 bg-[#1c1c1e] p-3 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
                role="dialog"
                aria-label={t("grid.adjust")}
                onMouseLeave={() => setHoverMode(null)}
              >
                <div className="mb-3 flex items-center gap-1.5">
                  {GRID_SPLIT_PRESETS.map((size) => {
                    const selected = preview.rows === size && preview.cols === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        className={cn(
                          "h-7 flex-1 rounded-lg text-[12px] font-medium transition-colors",
                          selected
                            ? "bg-white/16 text-white"
                            : "bg-white/[0.06] text-white/70 hover:bg-white/10 hover:text-white",
                        )}
                        disabled={isProcessing}
                        onMouseEnter={() => applyPreview({ rows: size, cols: size })}
                        onClick={() => confirmMode({ rows: size, cols: size })}
                      >
                        {size}×{size}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="grid gap-[3px]"
                  style={{ gridTemplateColumns: `repeat(${GRID_SPLIT_MAX}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: GRID_SPLIT_MAX * GRID_SPLIT_MAX }).map((_, index) => {
                    const row = Math.floor(index / GRID_SPLIT_MAX);
                    const col = index % GRID_SPLIT_MAX;
                    const nextMode = { rows: row + 1, cols: col + 1 };
                    const canApply = canApplyGridSplit(nextMode);
                    const active = row < preview.rows && col < preview.cols;
                    return (
                      <button
                        key={`${row}-${col}`}
                        type="button"
                        className={cn(
                          "aspect-square rounded-[4px] transition-colors",
                          active ? "bg-[#8ec8f0]" : "bg-[#2c2c2e] hover:bg-[#3a3a3c]",
                          !canApply && "cursor-not-allowed opacity-40 hover:bg-[#2c2c2e]",
                        )}
                        disabled={isProcessing || !canApply}
                        aria-label={`${row + 1} × ${col + 1}`}
                        onMouseEnter={() => {
                          if (canApply) applyPreview(nextMode);
                        }}
                        onClick={() => confirmMode(nextMode)}
                      />
                    );
                  })}
                </div>

                <p className="mt-2.5 text-center text-[12px] tabular-nums text-white/55">
                  {preview.rows} × {preview.cols}
                </p>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="inline-flex h-8 shrink-0 items-center rounded-full px-2.5 text-[13px] text-white/82 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
            disabled={isProcessing || !gridReady}
            onClick={onSelectAll}
          >
            {allSelected ? t("grid.clearSelection") : t("grid.selectAll")}
          </button>

          <button
            type="button"
            className="ml-0.5 inline-flex h-8 shrink-0 items-center rounded-full bg-[#d0d0d0] px-3.5 text-[13px] font-medium text-[#2a2a2a] transition-colors hover:bg-[#e4e4e4] disabled:cursor-not-allowed disabled:bg-white/18 disabled:text-white/35"
            disabled={!canSplit}
            onClick={onConfirm}
          >
            {isProcessing ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null}
            {isProcessing
              ? t("grid.splitting")
              : selectedCount > 0
                ? t("grid.splitCount", { count: selectedCount })
                : t("grid.split")}
            {!isProcessing ? <span className="ml-1">→</span> : null}
          </button>
        </div>
      </div>
    </>
  );
}
