"use client";

import { useTranslations } from "next-intl";

import { Button } from "@canvas/components/ui/button";
import { cn } from "@canvas/lib/utils";

export const GENERATION_BATCH_PROGRESS_SCHEMA_VERSION =
  "generation_batch_progress_1" as const;

export type GenerationBatchVariantUiStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export type GenerationBatchProgressVariant = {
  variantIndex: number;
  label?: string;
  status: GenerationBatchVariantUiStatus;
  externalTaskId?: string | null;
  lastError?: string;
};

export type GenerationBatchProgressBatchStatus =
  | "confirmed"
  | "settled_success"
  | "settled_partial"
  | "settled_failed"
  | "cancelled";

export type GenerationBatchProgressStructuredContent = {
  schemaVersion: typeof GENERATION_BATCH_PROGRESS_SCHEMA_VERSION;
  batchId: string;
  mediaType: "image" | "video";
  status: GenerationBatchProgressBatchStatus;
  variants: GenerationBatchProgressVariant[];
};

const VARIANT_STATUSES = new Set<GenerationBatchVariantUiStatus>([
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);

const BATCH_STATUSES = new Set<GenerationBatchProgressBatchStatus>([
  "confirmed",
  "settled_success",
  "settled_partial",
  "settled_failed",
  "cancelled",
]);

function isVariantStatus(value: unknown): value is GenerationBatchVariantUiStatus {
  return typeof value === "string" && VARIANT_STATUSES.has(value as GenerationBatchVariantUiStatus);
}

function isBatchStatus(value: unknown): value is GenerationBatchProgressBatchStatus {
  return typeof value === "string" && BATCH_STATUSES.has(value as GenerationBatchProgressBatchStatus);
}

export function parseGenerationBatchProgressStructuredContent(
  value: unknown,
): GenerationBatchProgressStructuredContent | null {
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== GENERATION_BATCH_PROGRESS_SCHEMA_VERSION) return null;
  if (typeof obj.batchId !== "string" || !obj.batchId) return null;
  if (obj.mediaType !== "image" && obj.mediaType !== "video") return null;
  if (!isBatchStatus(obj.status)) return null;
  if (!Array.isArray(obj.variants)) return null;

  const variants: GenerationBatchProgressVariant[] = [];
  for (const raw of obj.variants) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const variantIndex =
      typeof row.variantIndex === "number"
        ? row.variantIndex
        : typeof row.index === "number"
          ? row.index
          : NaN;
    if (!Number.isFinite(variantIndex) || !isVariantStatus(row.status)) continue;
    variants.push({
      variantIndex: Math.floor(variantIndex),
      label: typeof row.label === "string" ? row.label : undefined,
      status: row.status,
      externalTaskId:
        typeof row.externalTaskId === "string"
          ? row.externalTaskId
          : row.externalTaskId === null
            ? null
            : typeof row.taskId === "string"
              ? row.taskId
              : null,
      lastError: typeof row.lastError === "string" ? row.lastError : undefined,
    });
  }

  return {
    schemaVersion: GENERATION_BATCH_PROGRESS_SCHEMA_VERSION,
    batchId: obj.batchId,
    mediaType: obj.mediaType,
    status: obj.status,
    variants,
  };
}

export function parseGenerationBatchProgressFromPayload(
  payload: unknown,
): GenerationBatchProgressStructuredContent | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  return (
    parseGenerationBatchProgressStructuredContent(obj.generationBatchProgress) ??
    parseGenerationBatchProgressStructuredContent(obj.batchProgress) ??
    parseGenerationBatchProgressStructuredContent(obj.structuredContent) ??
    parseGenerationBatchProgressStructuredContent(payload)
  );
}

/** Submit-settlement copy — not async generation / out-of-band render progress. */
export function variantSubmitStatusLabel(
  variant: GenerationBatchProgressVariant,
): string {
  switch (variant.status) {
    case "pending":
      return "\u7b49\u5f85\u63d0\u4ea4";
    case "running":
      return "\u63d0\u4ea4\u4e2d";
    case "succeeded":
      return variant.externalTaskId
        ? `\u5df2\u63d0\u4ea4\uff08${variant.externalTaskId}\uff09`
        : "\u5df2\u63d0\u4ea4";
    case "failed":
      return "\u63d0\u4ea4\u5931\u8d25";
    case "cancelled":
      return "\u5df2\u53d6\u6d88";
    default:
      return "\u672a\u77e5";
  }
}


function variantSubmitStatusDisplay(
  variant: Parameters<typeof variantSubmitStatusLabel>[0],
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  switch (variant.status) {
    case "pending":
      return t("batch.waiting");
    case "running":
      return t("batch.submitting");
    case "succeeded":
      return variant.externalTaskId
        ? t("batch.submittedId", { id: variant.externalTaskId })
        : t("batch.submitted");
    case "failed":
      return t("batch.submitFailed");
    case "cancelled":
      return t("batch.cancelled");
    default:
      return t("batch.unknown");
  }
}

function variantStatusClass(status: GenerationBatchVariantUiStatus): string {
  switch (status) {
    case "succeeded":
      return "text-emerald-700 dark:text-emerald-300";
    case "failed":
      return "text-destructive";
    case "running":
      return "text-foreground";
    default:
      return "text-muted-foreground";
  }
}

export function GenerationBatchProgressCard({
  progress,
  className,
  disabled,
  interactive = false,
  onAcceptPartial,
  onRetryFailed,
  onCancel,
}: {
  progress: GenerationBatchProgressStructuredContent;
  className?: string;
  disabled?: boolean;
  interactive?: boolean;
  onAcceptPartial?: () => void;
  onRetryFailed?: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("flow");
  const mediaLabel = progress.mediaType === "video" ? t("tasks.video") : t("tasks.image");
  const canAccept =
    interactive &&
    progress.status === "settled_partial" &&
    Boolean(onAcceptPartial);
  const canRetry =
    interactive &&
    (progress.status === "settled_partial" || progress.status === "settled_failed") &&
    Boolean(onRetryFailed);
  const canCancel =
    interactive &&
    (progress.status === "settled_partial" || progress.status === "settled_failed") &&
    Boolean(onCancel);
  const showActions = canAccept || canRetry || canCancel;

  return (
    <div
      className={cn(
        "w-full min-w-0 rounded-lg border border-border/50 bg-muted/30 px-3 py-2 text-sm",
        className,
      )}
      data-generation-batch-progress="1"
      data-batch-id={progress.batchId}
      data-batch-status={progress.status}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{t("batch.progressTitle", { media: mediaLabel })}</span>
        <span>{t("batch.itemCount", { count: progress.variants.length })}</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {progress.variants.map((variant) => (
          <li
            key={variant.variantIndex}
            className="flex min-w-0 items-start justify-between gap-2 rounded-md border border-border/40 bg-background/40 px-2.5 py-1.5"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">
                {variant.label?.trim() || t("batch.variant", { index: variant.variantIndex + 1 })}
              </p>
              {variant.status === "failed" && variant.lastError ? (
                <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                  {variant.lastError}
                </p>
              ) : null}
            </div>
            <span
              className={cn(
                "shrink-0 text-[11px] leading-5",
                variantStatusClass(variant.status),
              )}
            >
              {variantSubmitStatusDisplay(variant, t)}
            </span>
          </li>
        ))}
      </ul>
      {showActions ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {canAccept ? (
            <Button
              size="sm"
              variant="default"
              disabled={disabled}
              onClick={onAcceptPartial}
            >
              {t("batch.accept")}
            </Button>
          ) : null}
          {canRetry ? (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={onRetryFailed}
            >
              {t("batch.retry")}
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={onCancel}
            >
              {t("batch.cancel")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {showActions ? (
        <p className="mt-2 text-[11px] text-muted-foreground">
          {progress.status === "settled_failed"
            ? t("batch.allFailed")
            : t("batch.partial")}
        </p>
      ) : null}
    </div>
  );
}
