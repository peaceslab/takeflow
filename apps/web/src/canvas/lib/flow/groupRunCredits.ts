import { formatCredits } from "@canvas/lib/utils";
import { QWEN_TEXT_CREDITS_MIN_CENTS } from "@canvas/lib/flow/textNodeCredits";

export type GroupRunCreditPart =
  | { kind: "amount"; cents: number }
  | { kind: "at-least"; cents: number }
  | { kind: "range"; minCents: number; maxCents: number }
  | { kind: "unknown" };

export function formatGroupRunCountLine(count: number): string {
  return `将执行 ${count} 个节点`;
}

export function formatGroupRunCreditsLine(estimate: GroupRunCreditPart): string {
  if (estimate.kind === "unknown") return "预计消耗 — 积分";
  if (estimate.kind === "amount") {
    return `预计消耗 ${formatCredits(estimate.cents, 0)} 积分`;
  }
  if (estimate.kind === "at-least") {
    return `预计消耗至少 ${formatCredits(estimate.cents, 0)} 积分`;
  }
  return `预计消耗 ${formatCredits(estimate.minCents, 0)}~${formatCredits(estimate.maxCents, 0)} 积分`;
}

function minCents(part: Exclude<GroupRunCreditPart, { kind: "unknown" }>): number {
  if (part.kind === "range") return part.minCents;
  return part.cents;
}

function maxCents(part: Exclude<GroupRunCreditPart, { kind: "unknown" }>): number {
  if (part.kind === "range") return part.maxCents;
  return part.cents;
}

export function sumGroupRunCredits(parts: GroupRunCreditPart[]): GroupRunCreditPart {
  const known = parts.filter(
    (part): part is Exclude<GroupRunCreditPart, { kind: "unknown" }> => part.kind !== "unknown",
  );
  if (known.length === 0) return { kind: "unknown" };
  const min = known.reduce((sum, part) => sum + minCents(part), 0);
  const hasRange = known.some((part) => part.kind === "range");
  const hasAtLeast = known.some((part) => part.kind === "at-least");
  if (!hasRange && !hasAtLeast) return { kind: "amount", cents: min };
  if (!hasRange) return { kind: "at-least", cents: min };
  return {
    kind: "range",
    minCents: min,
    maxCents: known.reduce((sum, part) => sum + maxCents(part), 0),
  };
}

export function isGroupRunCreditsEnough(
  availableCents: number,
  estimate: GroupRunCreditPart,
): boolean {
  if (estimate.kind === "unknown") return true;
  return availableCents >= minCents(estimate);
}

/**
 * 与操作区提交按钮同一口径：对口型优先，其次按 token 的下限~上限，其余为固定整数。
 * 按钮不显示数字时返回 unknown。
 */
export function operationCreditPart(input: {
  creditsCost: number;
  lipsync?: { min: number; max: number } | null;
  tokenPriced?: boolean;
}): GroupRunCreditPart {
  const lipsync = input.lipsync;
  if (lipsync) {
    if (lipsync.max <= 0) return { kind: "unknown" };
    if (lipsync.min === lipsync.max) return { kind: "amount", cents: lipsync.min };
    return { kind: "range", minCents: lipsync.min, maxCents: lipsync.max };
  }
  if (input.tokenPriced) {
    if (input.creditsCost <= 0) return { kind: "unknown" };
    if (input.creditsCost === QWEN_TEXT_CREDITS_MIN_CENTS) {
      return { kind: "amount", cents: input.creditsCost };
    }
    return {
      kind: "range",
      minCents: QWEN_TEXT_CREDITS_MIN_CENTS,
      maxCents: input.creditsCost,
    };
  }
  if (input.creditsCost <= 0) return { kind: "unknown" };
  return { kind: "amount", cents: input.creditsCost };
}
