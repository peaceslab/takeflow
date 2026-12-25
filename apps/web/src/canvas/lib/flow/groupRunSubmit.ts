import type { Node } from "@xyflow/react";
import {
  estimateCreditsCents,
  findPricingRule,
  getProviderCreditsInfo,
} from "@canvas/lib/creditsPricing";
import type { PricingRule } from "@canvas/lib/api/credits";
import type { ApiProviderInfo } from "@canvas/types/api";
import {
  isQwen38TextProvider,
  resolveTextNodeBillingCharCount,
  TEXT_NODE_MAX_COMPLETION_TOKENS,
} from "@canvas/lib/flow/textNodeCredits";
import { isOfficialTokenImageProvider } from "@canvas/lib/flow/sunburstOfficialCredits";
import {
  BAIDU_LIPSYNC_BILL_SEC_MAX,
  BAIDU_LIPSYNC_BILL_SEC_MIN,
  BAIDU_LIPSYNC_PROVIDER_ID,
} from "@canvas/lib/flow/baiduLipsyncCredits";
import { operationCreditPart, type GroupRunCreditPart } from "@canvas/lib/flow/groupRunCredits";
import {
  isVideoEditMode,
  isVideoExtendMode,
  resolveVideoEditBillingOutputDuration,
  resolveVideoExtendBillingOutputDuration,
} from "@canvas/lib/videoModeBehavior";
import { isWan30VideoProvider, resolveWan30BillingSeconds } from "@canvas/lib/flow/wan30VideoLimits";
import {
  SEEDANCE_DRAFT_RESOLUTION,
  estimateDraftFinalCents,
  isDraftModeAvailable,
  readSeedanceDraftFinalData,
} from "@canvas/lib/flow/seedanceDraft";

const BUSY_STATUS = new Set(["pending", "processing", "queued"]);

/**
 * 节点未挂载、没有 live draft 时，用直接前置补上文本计费字数和图片张数。
 * 已有 billingCharCount 时保持调用方传入的值。
 */
export function textNodeSnapshotData(
  node: { id: string; type?: string; data?: Record<string, unknown> | Node["data"] },
  nodes: readonly { id: string; type?: string; data?: Record<string, unknown> | Node["data"] }[],
  edges: readonly { source: string; target: string }[],
): Record<string, unknown> {
  const data = { ...((node.data ?? {}) as Record<string, unknown>) };
  if (node.type !== "textNode" || typeof data.billingCharCount === "number") return data;
  const texts: string[] = [];
  let imageCount = 0;
  for (const edge of edges) {
    if (edge.target !== node.id) continue;
    const source = nodes.find((item) => item.id === edge.source);
    if (!source) continue;
    const sourceData = (source.data ?? {}) as Record<string, unknown>;
    const status = typeof sourceData.status === "string" ? sourceData.status : "";
    if (BUSY_STATUS.has(status)) continue;
    if (source.type === "textNode" && typeof sourceData.result === "string" && sourceData.result.trim()) {
      texts.push(sourceData.result.trim());
    }
    if (
      (source.type === "imageNode" ||
        source.type === "panoramaNode" ||
        source.type === "processedImageNode") &&
      sourceData.result != null &&
      sourceData.result !== ""
    ) {
      imageCount += 1;
    }
  }
  const prompt = typeof data.prompt === "string" ? data.prompt : "";
  return {
    ...data,
    billingCharCount: resolveTextNodeBillingCharCount(texts, prompt),
    imageCount: typeof data.imageCount === "number" ? data.imageCount : imageCount,
  };
}

export function estimateNodeFromSnapshot(
  node: { type?: string; data?: Record<string, unknown> | Node["data"] },
  pricingRules: PricingRule[] | undefined,
  providers: ApiProviderInfo[] | undefined,
): GroupRunCreditPart {
  const data = (node.data ?? {}) as Record<string, unknown>;
  const provider = typeof data.provider === "string" ? data.provider.trim() : "";
  if (!provider || !pricingRules?.length) return { kind: "unknown" };
  const prompt = typeof data.prompt === "string" ? data.prompt : "";

  if (node.type === "videoNode") {
    const finalData = readSeedanceDraftFinalData(data);
    if (finalData) {
      const cents = estimateDraftFinalCents(finalData.billing, {
        providers: providers ?? [],
        pricingRules,
      });
      return cents === null ? { kind: "unknown" } : operationCreditPart({ creditsCost: cents });
    }
  }

  if (
    node.type === "videoNode" &&
    provider === BAIDU_LIPSYNC_PROVIDER_ID &&
    stringOr(data.videoMode, "") === "video-to-video"
  ) {
    const min = estimateNodeCents(
      node.type,
      { ...data, videoDuration: BAIDU_LIPSYNC_BILL_SEC_MIN },
      prompt,
      provider,
      pricingRules,
      providers,
    );
    const max = estimateNodeCents(
      node.type,
      { ...data, videoDuration: BAIDU_LIPSYNC_BILL_SEC_MAX },
      prompt,
      provider,
      pricingRules,
      providers,
    );
    return operationCreditPart({ creditsCost: max, lipsync: { min, max } });
  }

  const cents = estimateNodeCents(node.type, data, prompt, provider, pricingRules, providers);
  const tokenPriced =
    (node.type === "textNode" && usesQwenLlmTokenPricing(provider, pricingRules, providers)) ||
    ((node.type === "imageNode" || node.type === "panoramaNode") &&
      isOfficialTokenImageProvider(provider) &&
      cents > 0);
  return operationCreditPart({ creditsCost: cents, tokenPriced });
}

function usesQwenLlmTokenPricing(
  provider: string,
  pricingRules: PricingRule[],
  providers: ApiProviderInfo[] | undefined,
): boolean {
  if (!isQwen38TextProvider(provider)) return false;
  const { provider: unifiedProvider, model } = getProviderCreditsInfo(
    providers ?? [],
    provider,
    "text-to-text",
  );
  const rule = findPricingRule(
    pricingRules,
    unifiedProvider,
    model,
    "text-to-text",
    "default",
    false,
  );
  return rule?.unitType === "per_llm_tokens";
}

function estimateNodeCents(
  type: string | undefined,
  data: Record<string, unknown>,
  prompt: string,
  provider: string,
  pricingRules: PricingRule[],
  providers: ApiProviderInfo[] | undefined,
): number {
  if (type === "imageNode" || type === "panoramaNode") {
    return estimateCreditsCents({
      pricingRules,
      providers,
      providerId: provider,
      generationMode: "text-to-image",
      resolution: stringOr(data.resolution, "default"),
      imageCount: typeof data.imageCount === "number" ? data.imageCount : 1,
      quality: typeof data.quality === "string" ? data.quality : undefined,
    });
  }
  if (type === "videoNode") {
    const videoMode = stringOr(data.videoMode, "text-to-video");
    const draftModeOn =
      data.videoDraftMode === true &&
      isDraftModeAvailable(
        providers?.find((item) => item.id === provider),
        videoMode,
      );
    const inputVideoDurations = numberList(data.inputVideoDurations);
    const inputVideoDuration =
      typeof data.inputVideoDuration === "number"
        ? data.inputVideoDuration
        : inputVideoDurations.reduce((sum, duration) => sum + duration, 0);
    const outputDuration = typeof data.videoDuration === "number" ? data.videoDuration : 5;
    const billingOutputDuration = resolveVideoEditBillingOutputDuration(
      videoMode,
      inputVideoDuration,
      inputVideoDurations,
      typeof data.inputVideoCount === "number" ? data.inputVideoCount : undefined,
    );
    const extendBillingOutputDuration = resolveVideoExtendBillingOutputDuration(
      videoMode,
      outputDuration,
    );
    if (isVideoEditMode(videoMode) && billingOutputDuration === undefined) return 0;
    const duration = isVideoEditMode(videoMode)
      ? -1
      : (extendBillingOutputDuration ??
        (isWan30VideoProvider(provider)
          ? resolveWan30BillingSeconds({
              outputDuration,
              inputVideoSeconds: inputVideoDuration,
            })
          : outputDuration));
    return estimateCreditsCents({
      pricingRules,
      providers,
      providerId: provider,
      generationMode: videoMode,
      resolution: draftModeOn
        ? SEEDANCE_DRAFT_RESOLUTION
        : stringOr(data.videoResolution, "default"),
      duration,
      hasSound: data.hasSound === true,
      aspectRatio:
        isVideoEditMode(videoMode) || isVideoExtendMode(videoMode)
          ? "adaptive"
          : typeof data.videoAspectRatio === "string"
            ? data.videoAspectRatio
            : undefined,
      billingOutputDuration: extendBillingOutputDuration ?? billingOutputDuration,
      inputVideoDuration,
    });
  }
  if (type === "audioNode") {
    return estimateCreditsCents({
      pricingRules,
      providers,
      providerId: provider,
      generationMode: stringOr(data.audioMode, "text-to-audio"),
      resolution: "default",
      charCount: Math.max(prompt.trim().length, 1),
    });
  }
  if (type === "textNode") {
    const charCount =
      typeof data.billingCharCount === "number" ? data.billingCharCount : prompt.length;
    const imageCount = typeof data.imageCount === "number" ? data.imageCount : 0;
    return estimateCreditsCents({
      pricingRules,
      providers,
      providerId: provider,
      generationMode: "text-to-text",
      resolution: "default",
      charCount,
      imageCount,
      maxTokens: TEXT_NODE_MAX_COMPLETION_TOKENS,
    });
  }
  return 0;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function numberList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is number => typeof item === "number" && Number.isFinite(item));
}
