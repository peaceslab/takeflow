import {
  parseAskReceiptStructuredContent,
  type AskReceiptStructuredContent,
} from "@canvas/components/flow/agent/AskReceiptCard";
import {
  parseGenerationBatchConfirmStructuredContent,
  type GenerationBatchConfirmStructuredContent,
} from "@canvas/components/flow/agent/GenerationBatchConfirmCard";
import {
  parseGenerationBatchProgressStructuredContent,
  variantSubmitStatusLabel,
  type GenerationBatchProgressStructuredContent,
} from "@canvas/components/flow/agent/GenerationBatchProgressCard";

const PARAM_LABELS: Record<string, string> = {
  aspectRatio: "比例",
  resolution: "分辨率",
  durationSeconds: "时长",
  hasSound: "声音",
};

/**
 * Text the assistant bubble actually shows.
 * Structured cards replace message.content, so copy follows the card, not the hidden fallback.
 * Images and the clock are not part of the reply text.
 */
type ReplyCopyT = (key: string, values?: Record<string, string | number>) => string;

export function assistantReplyCopyText(
  message: {
    content?: string | null;
    structuredContent?: unknown;
  },
  t?: ReplyCopyT,
): string {
  const structured = message.structuredContent;
  const parts: string[] = [];
  const receipt = parseAskReceiptStructuredContent(structured);
  const batchConfirm = parseGenerationBatchConfirmStructuredContent(structured);
  const batchProgress = parseGenerationBatchProgressStructuredContent(structured);
  if (receipt) parts.push(formatAskReceipt(receipt));
  if (batchConfirm) parts.push(t ? formatBatchConfirmI18n(batchConfirm, t) : formatBatchConfirm(batchConfirm));
  if (batchProgress) parts.push(t ? formatBatchProgressI18n(batchProgress, t) : formatBatchProgress(batchProgress));
  if (parts.length === 0 && typeof message.content === "string") {
    parts.push(message.content.trim());
  }
  return parts.filter((part) => part.length > 0).join("\n\n");
}

function formatAskReceipt(receipt: AskReceiptStructuredContent): string {
  return receipt.entries
    .map((entry) => `${entry.question}：${entry.answer}`)
    .filter((line) => line !== "：")
    .join("\n");
}

function formatBatchConfirm(batch: GenerationBatchConfirmStructuredContent): string {
  const mediaLabel = batch.mediaType === "video" ? "视频" : "图片";
  const lines = [`确认生成${mediaLabel}任务？`];
  const parameters = batch.parameters ? Object.entries(batch.parameters) : [];
  if (parameters.length > 0) {
    lines.push(
      parameters
        .map(([key, value]) => `${PARAM_LABELS[key] ?? key}: ${formatParamValue(key, value)}`)
        .join("  "),
    );
  }
  batch.items.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.label} ×${item.variants}`);
    if (item.prompt.trim()) lines.push(item.prompt.trim());
  });
  return lines.join("\n");
}

function formatParamValue(key: string, value: string | number | boolean): string {
  if (key === "durationSeconds") return `${value} 秒`;
  if (key === "hasSound") return value ? "开" : "关";
  return String(value);
}

function formatBatchProgress(progress: GenerationBatchProgressStructuredContent): string {
  const mediaLabel = progress.mediaType === "video" ? "视频" : "图片";
  const lines = [`批量${mediaLabel}提交进度`];
  for (const variant of progress.variants) {
    const label = variant.label?.trim() || `变体 ${variant.variantIndex + 1}`;
    const status = variantSubmitStatusLabel(variant);
    lines.push(variant.lastError && variant.status === "failed" ? `${label} ${status} ${variant.lastError}` : `${label} ${status}`);
  }
  return lines.join("\n");
}

const COPY_PARAM_KEYS: Record<string, string> = {
  aspectRatio: "batch.aspect",
  resolution: "batch.resolution",
  durationSeconds: "batch.duration",
  hasSound: "batch.sound",
};

function formatBatchConfirmI18n(
  batch: GenerationBatchConfirmStructuredContent,
  t: ReplyCopyT,
): string {
  const mediaLabel = batch.mediaType === "video" ? t("tasks.video") : t("tasks.image");
  const lines = [t("batch.confirmTitle", { media: mediaLabel })];
  const parameters = batch.parameters ? Object.entries(batch.parameters) : [];
  if (parameters.length > 0) {
    lines.push(
      parameters
        .map(([key, value]) => {
          const label = COPY_PARAM_KEYS[key] ? t(COPY_PARAM_KEYS[key]) : key;
          return `${label}: ${formatParamValueI18n(key, value, t)}`;
        })
        .join("  "),
    );
  }
  batch.items.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.label} ×${item.variants}`);
    if (item.prompt.trim()) lines.push(item.prompt.trim());
  });
  return lines.join("\n");
}

function formatParamValueI18n(
  key: string,
  value: string | number | boolean,
  t: ReplyCopyT,
): string {
  if (key === "durationSeconds") return t("batch.seconds", { value: String(value) });
  if (key === "hasSound") return value ? t("batch.on") : t("batch.off");
  return String(value);
}

function formatBatchProgressI18n(
  progress: GenerationBatchProgressStructuredContent,
  t: ReplyCopyT,
): string {
  const mediaLabel = progress.mediaType === "video" ? t("tasks.video") : t("tasks.image");
  const lines = [t("batch.progressTitle", { media: mediaLabel })];
  for (const variant of progress.variants) {
    const label = variant.label?.trim() || t("batch.variant", { index: variant.variantIndex + 1 });
    const status = formatVariantStatusI18n(variant, t);
    lines.push(variant.lastError && variant.status === "failed" ? `${label} ${status} ${variant.lastError}` : `${label} ${status}`);
  }
  return lines.join("\n");
}

function formatVariantStatusI18n(
  variant: GenerationBatchProgressStructuredContent["variants"][number],
  t: ReplyCopyT,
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
