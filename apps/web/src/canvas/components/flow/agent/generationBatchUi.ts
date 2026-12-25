import type { ConfirmationRequiredPayload, ConfirmationOption } from "@canvas/lib/api/agent/types";
import {
  parseGenerationBatchConfirmFromPayload,
  type GenerationBatchConfirmStructuredContent,
} from "./GenerationBatchConfirmCard";
import {
  parseGenerationBatchProgressFromPayload,
  type GenerationBatchProgressStructuredContent,
} from "./GenerationBatchProgressCard";

export const GENERATION_BATCH_CONFIRM_INTERRUPT_TYPE = "generation_batch_confirm";
export const GENERATION_BATCH_SETTLEMENT_INTERRUPT_TYPE = "generation_batch_settlement";

export const GENERATION_BATCH_OPTION_IDS = {
  confirm: "confirm",
  cancel: "cancel",
  acceptPartial: "accept_partial",
  retryFailed: "retry_failed",
} as const;

function optionIdOf(opt: ConfirmationOption): string {
  return String(opt.optionId ?? opt.id ?? "").trim();
}

/**
 * Resolve a preferred optionId from confirmation.options, falling back to the preferred id
 * when the payload omits options (backend may rely on fixed contract ids).
 */
export function resolveConfirmationOptionId(
  confirmation: ConfirmationRequiredPayload | null | undefined,
  preferredId: string,
  aliases: string[] = [],
): string {
  const options = Array.isArray(confirmation?.options) ? confirmation!.options! : [];
  const wanted = new Set(
    [preferredId, ...aliases].map((s) => s.trim().toLowerCase()).filter(Boolean),
  );
  for (const opt of options) {
    const id = optionIdOf(opt);
    if (id && wanted.has(id.toLowerCase())) return id;
  }
  for (const opt of options) {
    const label = String(opt.label ?? "").trim().toLowerCase();
    if (!label) continue;
    if (preferredId === GENERATION_BATCH_OPTION_IDS.confirm && /确认|提交|同意/.test(label)) {
      const id = optionIdOf(opt);
      if (id) return id;
    }
    if (preferredId === GENERATION_BATCH_OPTION_IDS.cancel && /取消|拒绝|放弃/.test(label)) {
      const id = optionIdOf(opt);
      if (id) return id;
    }
    if (
      preferredId === GENERATION_BATCH_OPTION_IDS.acceptPartial &&
      /接受|已提交/.test(label)
    ) {
      const id = optionIdOf(opt);
      if (id) return id;
    }
    if (
      preferredId === GENERATION_BATCH_OPTION_IDS.retryFailed &&
      /重试|失败/.test(label)
    ) {
      const id = optionIdOf(opt);
      if (id) return id;
    }
  }
  return preferredId;
}

export function extractGenerationBatchConfirm(
  confirmation: ConfirmationRequiredPayload | null | undefined,
): GenerationBatchConfirmStructuredContent | null {
  if (!confirmation) return null;
  const interruptType = String(confirmation.interruptType ?? "");
  const parsed = parseGenerationBatchConfirmFromPayload(confirmation);
  if (parsed) return parsed;
  if (interruptType === GENERATION_BATCH_CONFIRM_INTERRUPT_TYPE) {
    return parseGenerationBatchConfirmFromPayload(confirmation);
  }
  return null;
}

export function extractGenerationBatchProgress(
  confirmation: ConfirmationRequiredPayload | null | undefined,
): GenerationBatchProgressStructuredContent | null {
  if (!confirmation) return null;
  const interruptType = String(confirmation.interruptType ?? "");
  const parsed = parseGenerationBatchProgressFromPayload(confirmation);
  if (parsed) return parsed;
  if (interruptType === GENERATION_BATCH_SETTLEMENT_INTERRUPT_TYPE) {
    return parseGenerationBatchProgressFromPayload(confirmation);
  }
  return null;
}
