"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAsset } from "@canvas/lib/api/assets";
import { cn } from "@canvas/lib/utils";

export const GENERATION_BATCH_CONFIRM_SCHEMA_VERSION =
  "generation_batch_confirm_1" as const;

export type GenerationBatchConfirmItem = {
  label: string;
  /** Prompt shown on the card. Confirm can edit it before submit. */
  prompt: string;
  /** Variant count for this item (1–4). */
  variants: number;
  /** Stable shot index for video confirm edits. */
  variantIndex?: number;
  /** Suggested seconds, already snapped to the model list when known. */
  durationSeconds?: number;
};

export type GenerationBatchConfirmEdit = {
  variantIndex: number;
  prompt: string;
  durationSeconds?: number;
};

export type GenerationBatchConfirmStatus =
  | "proposed"
  | "confirmed"
  | "cancelled";

export type GenerationBatchConfirmStructuredContent = {
  schemaVersion: typeof GENERATION_BATCH_CONFIRM_SCHEMA_VERSION;
  batchId: string;
  mediaType: "image" | "video";
  items: GenerationBatchConfirmItem[];
  status: GenerationBatchConfirmStatus;
  /** Bound reference assets for read-only thumbs (T20). */
  referenceAssetIds?: string[];
  /** User-selected technical parameters shown before submit. */
  parameters?: Record<string, string | number | boolean>;
  /** Lengths the current video model accepts. One control per shot. */
  durationOptions?: number[];
};

function isConfirmStatus(value: unknown): value is GenerationBatchConfirmStatus {
  return value === "proposed" || value === "confirmed" || value === "cancelled";
}

export function parseGenerationBatchConfirmStructuredContent(
  value: unknown,
): GenerationBatchConfirmStructuredContent | null {
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== GENERATION_BATCH_CONFIRM_SCHEMA_VERSION) return null;
  if (typeof obj.batchId !== "string" || !obj.batchId) return null;
  if (obj.mediaType !== "image" && obj.mediaType !== "video") return null;
  if (!Array.isArray(obj.items) || obj.items.length === 0) return null;
  if (!isConfirmStatus(obj.status)) return null;

  const items: GenerationBatchConfirmItem[] = [];
  for (const raw of obj.items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.label !== "string" || typeof item.prompt !== "string") continue;
    const variants =
      typeof item.variants === "number"
        ? item.variants
        : typeof item.count === "number"
          ? item.count
          : NaN;
    if (!Number.isFinite(variants) || variants < 1) continue;
    const durationSeconds =
      typeof item.durationSeconds === "number" && item.durationSeconds > 0
        ? item.durationSeconds
        : undefined;
    const variantIndex =
      typeof item.variantIndex === "number" && Number.isFinite(item.variantIndex)
        ? Math.floor(item.variantIndex)
        : undefined;
    items.push({
      label: item.label,
      prompt: item.prompt,
      variants: Math.floor(variants),
      ...(variantIndex != null ? { variantIndex } : {}),
      ...(durationSeconds != null ? { durationSeconds } : {}),
    });
  }
  if (items.length === 0) return null;

  const referenceAssetIds = Array.isArray(obj.referenceAssetIds)
    ? obj.referenceAssetIds.filter((id): id is string => typeof id === "string" && Boolean(id))
    : undefined;

  const parameters =
    obj.parameters && typeof obj.parameters === "object" && !Array.isArray(obj.parameters)
      ? (obj.parameters as Record<string, string | number | boolean>)
      : undefined;

  const durationOptions = Array.isArray(obj.durationOptions)
    ? obj.durationOptions.filter((value): value is number => typeof value === "number" && value > 0)
    : undefined;

  return {
    schemaVersion: GENERATION_BATCH_CONFIRM_SCHEMA_VERSION,
    batchId: obj.batchId,
    mediaType: obj.mediaType,
    items,
    status: obj.status,
    ...(referenceAssetIds && referenceAssetIds.length > 0 ? { referenceAssetIds } : {}),
    ...(parameters && Object.keys(parameters).length > 0 ? { parameters } : {}),
    ...(durationOptions && durationOptions.length > 0 ? { durationOptions } : {}),
  };
}

/** Prefer nested batch payload fields used by confirmation.required / pendingInterrupt. */
export function parseGenerationBatchConfirmFromPayload(
  payload: unknown,
): GenerationBatchConfirmStructuredContent | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  return (
    parseGenerationBatchConfirmStructuredContent(obj.generationBatch) ??
    parseGenerationBatchConfirmStructuredContent(obj.batchConfirm) ??
    parseGenerationBatchConfirmStructuredContent(obj.batch) ??
    parseGenerationBatchConfirmStructuredContent(obj.structuredContent) ??
    parseGenerationBatchConfirmStructuredContent(payload)
  );
}

const PARAM_LABEL_KEYS = {
  aspectRatio: "batch.aspect",
  resolution: "batch.resolution",
  durationSeconds: "batch.duration",
  hasSound: "batch.sound",
} as const;

function formatParamValue(key: string, value: string | number | boolean, t: (key: string, values?: Record<string, string | number>) => string): string {
  if (key === "durationSeconds") {
    const seconds = typeof value === "number" ? value : String(value);
    return t("batch.seconds", { value: seconds });
  }
  if (key === "hasSound") return value ? t("batch.on") : t("batch.off");
  return String(value);
}

/**
 * Batch confirm surface — same shell as CapabilityParameterCard / ask forms.
 */
export function GenerationBatchConfirmCard({
  batch,
  className,
  disabled,
  interactive = false,
  onConfirm,
  onCancel,
}: {
  batch: GenerationBatchConfirmStructuredContent;
  className?: string;
  disabled?: boolean;
  /** When true, render Confirm / Cancel (interrupt surface). History bubbles stay read-only. */
  interactive?: boolean;
  onConfirm?: (edits?: GenerationBatchConfirmEdit[]) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("flow");
  const mediaLabel = batch.mediaType === "video" ? t("tasks.video") : t("tasks.image");
  const totalVariants = batch.items.reduce((sum, item) => sum + item.variants, 0);
  const showActions =
    interactive && batch.status === "proposed" && (onConfirm || onCancel);
  const refs = batch.referenceAssetIds ?? [];
  const durationOptions = batch.durationOptions ?? [];
  const editShots = interactive;
  const editVideoDuration = editShots && batch.mediaType === "video";
  const [shotDrafts, setShotDrafts] = useState(() =>
    batch.items.map((item, index) => ({
      prompt: item.prompt,
      durationSeconds: item.durationSeconds ?? durationOptions[0],
      variantIndex: item.variantIndex ?? index,
    })),
  );
  const paramEntries = (batch.parameters ? Object.entries(batch.parameters) : []).filter(
    ([key]) => !(editVideoDuration && /duration|\u65f6\u957f/i.test(key)),
  );
  const promptsReady = !editShots || shotDrafts.every((draft) => draft.prompt.trim());
  const submitEdits = () => {
    if (!onConfirm) return;
    if (!editShots) {
      onConfirm();
      return;
    }
    onConfirm(
      shotDrafts
        .filter((draft) => draft.prompt.trim())
        .map((draft) => ({
          variantIndex: draft.variantIndex,
          prompt: draft.prompt.trim(),
          ...(editVideoDuration && draft.durationSeconds != null
            ? { durationSeconds: draft.durationSeconds }
            : {}),
        })),
    );
  };

  return (
    <div
      className={cn(
        "flex max-h-[min(42vh,22rem)] flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-900/90 text-base shadow-sm dark:bg-zinc-900/80",
        className,
      )}
      data-generation-batch-confirm="1"
      data-batch-id={batch.batchId}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-2.5 py-2">
        <div className="min-w-0">
          <p className="text-sm font-medium leading-snug text-foreground">
            {t("batch.confirmTitle", { media: mediaLabel })}
          </p>
          <p className="text-xs tabular-nums text-muted-foreground">
            {t("batch.groupCount", { groups: batch.items.length, variants: totalVariants })}
          </p>
        </div>
        {showActions ? (
          <div className="flex shrink-0 items-center gap-2.5">
            {onCancel ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onCancel}
                className="px-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                {t("batch.cancel")}
              </button>
            ) : null}
            {onConfirm ? (
              <button
                type="button"
                disabled={disabled || !promptsReady}
                onClick={submitEdits}
                className={cn(
                  "h-8 rounded-full bg-white px-4 text-[13px] font-medium text-black transition-opacity",
                  "disabled:cursor-not-allowed disabled:opacity-40",
                )}
              >
                {t("batch.confirm")}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">

      {refs.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {refs.map((assetId) => (
            <ConfirmRefThumb key={assetId} assetId={assetId} />
          ))}
        </div>
      ) : null}

      {paramEntries.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          {paramEntries.map(([key, value]) => (
            <span key={key}>
              {(PARAM_LABEL_KEYS[key as keyof typeof PARAM_LABEL_KEYS] ? t(PARAM_LABEL_KEYS[key as keyof typeof PARAM_LABEL_KEYS]) : key)}: {formatParamValue(key, value, t)}
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        {batch.items.map((item, index) => {
          const draft = shotDrafts[index];
          return (
          <div
            key={`${item.label}-${index}`}
            className="flex w-full items-start gap-2 rounded-md border border-transparent px-2 py-1.5"
          >
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-white/10 text-[11px] font-medium tabular-nums text-white">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium leading-snug text-foreground">{item.label}</p>
                {editVideoDuration && durationOptions.length > 0 && draft ? (
                  <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    {t("batch.duration")}
                    <select
                      aria-label={t("batch.durationOf", { label: item.label })}
                      disabled={disabled}
                      value={String(draft.durationSeconds ?? durationOptions[0])}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        setShotDrafts((prev) =>
                          prev.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, durationSeconds: next } : row,
                          ),
                        );
                      }}
                      className="h-7 rounded-md border border-white/15 bg-zinc-950 px-1.5 text-xs text-foreground"
                    >
                      {durationOptions.map((seconds) => (
                        <option key={seconds} value={seconds}>
                          {t("batch.seconds", { value: seconds })}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    {item.durationSeconds != null ? t("batch.secondsDot", { value: item.durationSeconds }) : ""}×
                    {item.variants}
                  </span>
                )}
              </div>
              {editShots && draft ? (
                <textarea
                  aria-label={t("batch.promptOf", { label: item.label })}
                  disabled={disabled}
                  value={draft.prompt}
                  onChange={(event) => {
                    const prompt = event.target.value;
                    setShotDrafts((prev) =>
                      prev.map((row, rowIndex) => (rowIndex === index ? { ...row, prompt } : row)),
                    );
                  }}
                  className="mt-1 min-h-16 w-full resize-y rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs leading-relaxed text-foreground"
                />
              ) : (
                <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                  {item.prompt}
                </p>
              )}
            </div>
          </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}

function ConfirmRefThumb({ assetId }: { assetId: string }) {
  const t = useTranslations("flow");
  const { data: url } = useQuery({
    queryKey: ["batch-confirm-ref", assetId],
    queryFn: async () => {
      const asset = await getAsset(assetId);
      const oss = typeof asset.oss_url === "string" ? asset.oss_url.trim() : "";
      return oss || null;
    },
    staleTime: 5 * 60_000,
  });
  if (!url) {
    return (
      <div className="flex size-10 items-center justify-center rounded border border-white/10 bg-white/5 text-[10px] text-muted-foreground">
        {t("batch.imageFallback")}
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={t("batch.referenceAlt")}
      className="size-10 rounded border border-white/10 object-cover"
    />
  );
}
