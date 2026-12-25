/**
 * MiniMax H3 前端预估计费常量与公式。
 * 数值与后端 `china-digital-server/src/generate/utils/minimax-h3-pricing.ts` 保持同步。
 */
export const MINIMAX_H3_FREE_INPUT_IMAGES = 5;
export const MINIMAX_H3_CREDITS_PER_EXTRA_IMAGE = 280;

export const MINIMAX_H3_RATE_CENTS: Record<"768P" | "2K", number> = {
  "768P": 700,
  "2K": 1120,
};

export function calculateMinimaxH3CreditsCents(params: {
  resolution: string;
  durationSeconds: number;
  inputVideoSeconds?: number;
  billableImageCount?: number;
  creditsPerUnit?: number;
}): number {
  const resolution = params.resolution;
  const rate =
    typeof params.creditsPerUnit === "number"
      ? params.creditsPerUnit
      : resolution === "768P" || resolution === "2K"
        ? MINIMAX_H3_RATE_CENTS[resolution]
        : MINIMAX_H3_RATE_CENTS["2K"];

  const outputSeconds = Number(params.durationSeconds) || 0;
  const inputVideoSeconds = Number(params.inputVideoSeconds) || 0;
  const billableImageCount = Math.max(0, Number(params.billableImageCount) || 0);
  const extraImages = Math.max(
    0,
    billableImageCount - MINIMAX_H3_FREE_INPUT_IMAGES,
  );

  return (
    (outputSeconds + inputVideoSeconds) * rate +
    extraImages * MINIMAX_H3_CREDITS_PER_EXTRA_IMAGE
  );
}
