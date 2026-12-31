import { formatCredits, formatPromptForAI } from "@canvas/lib/utils";

export const TEXT_NODE_MAX_COMPLETION_TOKENS = 8192;
export const QWEN_TEXT_CREDITS_MIN_CENTS = 100; // 1 积分下限
export const QWEN_TEXT_CREDITS_TITLE =
  "先按上限冻结积分，完成后按实际 token 用量多退少补";
/** 仅前置图片、用户未输入时的看图/反推默认指令（后端 prompt 不能为空）。 */
export const TEXT_NODE_IMAGE_ONLY_DEFAULT_PROMPT = "请根据图片生成详细的提示词。";

const QWEN_38_TEXT_PROVIDER_IDS = new Set(["qwen-3.8-max", "qwen-3.8-flash"]);

export function isQwen38TextProvider(providerId?: string | null): boolean {
  return !!providerId && QWEN_38_TEXT_PROVIDER_IDS.has(providerId);
}

export function canGenerateTextNode(options: {
  prompt: string;
  hasCompletedTextPredecessor: boolean;
  hasCompletedImage: boolean;
  hasCompletedVideo?: boolean;
  hasCompletedAudio?: boolean;
}): boolean {
  return !!(
    options.prompt.trim() ||
    options.hasCompletedTextPredecessor ||
    options.hasCompletedImage ||
    options.hasCompletedVideo ||
    options.hasCompletedAudio
  );
}

/** 与 TextNode.handleGenerate 提交串同一口径：前置文本 + 本地输入，再 formatPromptForAI。 */
export function buildTextNodeBillingPrompt(
  predecessorTexts: string[],
  localPrompt: string,
): string {
  return resolveTextNodeSubmitPrompt(predecessorTexts, localPrompt, false);
}

/** 提交给文本 API 的 prompt：无文案但有图时补默认反推指令。 */
export function resolveTextNodeSubmitPrompt(
  predecessorTexts: string[],
  localPrompt: string,
  hasImages: boolean,
): string {
  const textParts = [...predecessorTexts];
  const userPromptLine = localPrompt.trim();
  if (userPromptLine) {
    textParts.push(userPromptLine);
  } else if (hasImages && textParts.length === 0) {
    textParts.push(TEXT_NODE_IMAGE_ONLY_DEFAULT_PROMPT);
  }
  return formatPromptForAI(textParts.join("\n"));
}

export function resolveTextNodeBillingCharCount(
  predecessorTexts: string[],
  localPrompt: string,
): number {
  return buildTextNodeBillingPrompt(predecessorTexts, localPrompt).length;
}

export function formatQwenTextCreditsLabel(
  minCents: number,
  maxCents: number,
): string | null {
  if (maxCents <= 0) return null;
  if (minCents === maxCents) {
    return formatCredits(minCents, 0);
  }
  return `${formatCredits(minCents, 0)}~${formatCredits(maxCents, 0)}`;
}
