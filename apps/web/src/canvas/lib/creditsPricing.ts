import type { ApiProviderInfo } from "@canvas/types/api";
import type { PricingRule } from "@canvas/lib/api/credits";
import { calculateMinimaxH3CreditsCents } from "@canvas/lib/minimaxH3Pricing";

export interface CharacterTierConfig {
  countMode?: "all_chars" | "no_whitespace";
  maxChars?: number;
  overflowPolicy?: "reject";
  tiers?: Array<{ min: number; max: number; creditsCents: number }>;
}

/**
 * 与 china-digital-server klingV4BillableSeconds 一致。
 * 无输入视频按输出秒；有输入视频且输入不超过输出时按输出×2，输入更长时按输入+输出。
 * 视频编辑的 duration=-1 表示跟随原片。输出秒取原片时长四舍五入，并限制在 3～30。
 */
function klingV4BillableSeconds(input: {
  mode?: string;
  duration?: number;
  inputVideoDuration?: number;
}): number {
  const inputSeconds = Number(input.inputVideoDuration) || 0;
  const followSource =
    input.mode === "video-edit" &&
    (input.duration === undefined || input.duration === -1);
  const output = followSource
    ? inputSeconds > 0
      ? Math.min(30, Math.max(3, Math.round(inputSeconds)))
      : 10
    : input.duration == null
      ? 5
      : Number(input.duration);
  const hasInputVideo =
    input.mode === "video-to-video" || input.mode === "video-edit";
  if (!hasInputVideo) return output;
  if (inputSeconds > output) return inputSeconds + output;
  return output * 2;
}

function resolveCharacterTierCreditsCents(
  charCount: number,
  tierConfig: CharacterTierConfig,
): number {
  const tiers = tierConfig.tiers ?? [];
  if (tiers.length === 0) {
    return 1000;
  }

  const effectiveCount = charCount <= 0 ? 1 : charCount;

  if (tierConfig.maxChars != null && effectiveCount > tierConfig.maxChars) {
    return tiers[tiers.length - 1]?.creditsCents ?? 1000;
  }

  const tier = tiers.find(
    (item) => effectiveCount >= item.min && effectiveCount <= item.max,
  );
  return tier?.creditsCents ?? tiers[tiers.length - 1]?.creditsCents ?? 1000;
}

/**
 * Seedance 2.0 分辨率 + 宽高比 → 实际宽高像素对照表
 * 用于 per_million_tokens 计费公式中的 W×H 参数
 * 对应后端 GenerateService.SEEDANCE20_DIMENSIONS
 */
const SEEDANCE20_DIMENSIONS: Record<
  string,
  Record<string, { w: number; h: number }>
> = {
  "480p": {
    "16:9": { w: 864, h: 496 },
    "4:3": { w: 752, h: 560 },
    "1:1": { w: 640, h: 640 },
    "3:4": { w: 560, h: 752 },
    "9:16": { w: 496, h: 864 },
    "21:9": { w: 992, h: 432 },
  },
  "720p": {
    "16:9": { w: 1280, h: 720 },
    "4:3": { w: 1112, h: 834 },
    "1:1": { w: 960, h: 960 },
    "3:4": { w: 834, h: 1112 },
    "9:16": { w: 720, h: 1280 },
    "21:9": { w: 1470, h: 630 },
  },
  "1080p": {
    "16:9": { w: 1920, h: 1080 },
    "4:3": { w: 1664, h: 1248 },
    "1:1": { w: 1440, h: 1440 },
    "3:4": { w: 1248, h: 1664 },
    "9:16": { w: 1080, h: 1920 },
    "21:9": { w: 2206, h: 946 },
  },
  // 4K 仅标准模型（doubao-seedance-2-0）支持，Fast 不支持
  "4k": {
    "16:9": { w: 3840, h: 2160 },
    "4:3": { w: 3326, h: 2494 },
    "1:1": { w: 2880, h: 2880 },
    "3:4": { w: 2494, h: 3326 },
    "9:16": { w: 2160, h: 3840 },
    "21:9": { w: 4398, h: 1886 },
  },
};

/** Seedance 2.5 官方像素表（与后端 seedance-dimensions.ts 一致） */
const SEEDANCE25_DIMENSIONS: Record<
  string,
  Record<string, { w: number; h: number }>
> = {
  "480p": {
    "16:9": { w: 854, h: 480 },
    "4:3": { w: 752, h: 560 },
    "1:1": { w: 640, h: 640 },
    "3:4": { w: 560, h: 752 },
    "9:16": { w: 480, h: 854 },
    "21:9": { w: 992, h: 432 },
  },
  "720p": {
    "16:9": { w: 1280, h: 720 },
    "4:3": { w: 1112, h: 834 },
    "1:1": { w: 960, h: 960 },
    "3:4": { w: 834, h: 1112 },
    "9:16": { w: 720, h: 1280 },
    "21:9": { w: 1470, h: 630 },
  },
  "1080p": {
    "16:9": { w: 1920, h: 1080 },
    "4:3": { w: 1664, h: 1248 },
    "1:1": { w: 1440, h: 1440 },
    "3:4": { w: 1248, h: 1664 },
    "9:16": { w: 1080, h: 1920 },
    "21:9": { w: 2206, h: 946 },
  },
  "4k": {
    "16:9": { w: 3840, h: 2160 },
    "4:3": { w: 3326, h: 2494 },
    "1:1": { w: 2880, h: 2880 },
    "3:4": { w: 2494, h: 3326 },
    "9:16": { w: 2160, h: 3840 },
    "21:9": { w: 4398, h: 1886 },
  },
};

const SEEDANCE25_PROVIDER_IDS = new Set([
  "jimeng-seedance-2.5",
  "jimeng-seedance-2.5-flash",
  "dawnload-seedance-2.5",
  "dawnload-seedance-2.5-flash",
]);

/**
 * Seedance 2.0 系（满血 / Fast / Mini / 补贴 / 白云）与其它非 2.5 的
 * per_million_tokens 预估共用 SEEDANCE20_DIMENSIONS（与后端一致）。
 */
function getSeedanceDimensions(
  providerId: string,
  resolution: string,
  aspectRatio: string,
): { w: number; h: number } {
  const table = SEEDANCE25_PROVIDER_IDS.has(providerId)
    ? SEEDANCE25_DIMENSIONS
    : SEEDANCE20_DIMENSIONS;
  const resMap = table[resolution];
  if (!resMap) return { w: 1280, h: 720 };
  const ratio =
    !aspectRatio || aspectRatio === "adaptive" ? "16:9" : aspectRatio;
  return resMap[ratio] ?? resMap["16:9"] ?? { w: 1280, h: 720 };
}

/**
 * 从 provider 列表解析计费用的 providerFamily + model（与后端 CreditsPricingService 维度对齐）
 */
export function getProviderCreditsInfo(
  providers: ApiProviderInfo[],
  providerId: string,
  generationMode?: string,
  quality?: string,
): { provider: string; model: string } {
  const providerInfo = providers.find((p) => p.id === providerId);

  if (providerInfo?.pricingConfig) {
    const { defaultModel, models, qualityModels } = providerInfo.pricingConfig;
    const modelMap = models as Record<string, string> | undefined;
    const qualityMap = qualityModels as Record<string, string> | undefined;
    // 优先级：qualityModels[quality] > models[generationMode] > defaultModel
    const model =
      (quality && qualityMap?.[quality]) ||
      (generationMode && modelMap?.[generationMode]) ||
      defaultModel;
    const providerFamily = providerInfo.providerFamily || providerInfo.id;
    return { provider: providerFamily, model };
  }

  return { provider: providerId, model: providerId };
}

/**
 * 在定价规则中查找匹配项（精确 resolution，降级 default；hasSound 可回退 false）
 */
export function findPricingRule(
  rules: PricingRule[],
  provider: string,
  model: string,
  generationMode: string,
  res: string,
  hasSound = false,
): PricingRule | undefined {
  const list = Array.isArray(rules) ? rules : [];
  let rule = list.find(
    (r) =>
      r.provider === provider &&
      r.model === model &&
      r.generationMode === generationMode &&
      r.resolution === res &&
      r.hasSound === hasSound,
  );
  if (!rule && res !== "default") {
    rule = list.find(
      (r) =>
        r.provider === provider &&
        r.model === model &&
        r.generationMode === generationMode &&
        r.resolution === "default" &&
        r.hasSound === hasSound,
    );
  }
  if (!rule && hasSound) {
    return findPricingRule(list, provider, model, generationMode, res, false);
  }
  return rule;
}

export interface EstimateCreditsCentsOptions {
  pricingRules: PricingRule[] | undefined;
  providers: ApiProviderInfo[] | undefined;
  providerId: string;
  generationMode: string;
  resolution?: string;
  hasSound?: boolean;
  imageCount?: number;
  duration?: number;
  /**
   * per_million_tokens 专用（Seedance 2.0 等模型）
   * 不传时使用默认 16:9 对应的宽高
   */
  aspectRatio?: string;
  /**
   * per_million_tokens 专用：输入视频总时长（秒）
   * 视频输入模式下可由前端异步获取后传入，估算时传 0 也可
   */
  inputVideoDuration?: number;
  /** API duration=-1 时用于预估的输出时长，不改变上游请求。 */
  billingOutputDuration?: number;
  /**
   * 图片画质档位（low/medium/high）。命中 provider.pricingConfig.qualityModels 时
   * 影响计费 model 选择，从而切换 credit_pricing 中匹配的规则。
   */
  quality?: string;
  /**
   * per_character_tier：计费 prompt 字数（countRealChars）。
   * per_llm_tokens：提交 prompt 的 JS 字符串 `.length`（UTF-16 code units），
   * 与后端 `prompt.length` 对齐，**不要**用 countRealChars。
   */
  charCount?: number;
  /**
   * per_llm_tokens 专用：输出上限（Qwen 文本节点画布默认 8192）。
   * 非有限正数时按 8192 计。
   */
  maxTokens?: number;
  /**
   * per_video_enhance / per_video_interpolation 专用：输出档位 × fps 桶系数（默认 1）
   * 公式 ceil(durationSec/60 * creditsPerUnit * coefficient)，禁止按秒乘单价
   */
  videoEnhanceCoefficient?: number;
}

/**
 * 预估单次任务消耗（单位：积分「分」，已按整积分档位向上取整）。
 * 与 GenerateService.buildCreditsHook 中 Math.ceil(cost / 100) * 100 一致。
 */
export function estimateCreditsCents(
  options: EstimateCreditsCentsOptions,
): number {
  const {
    pricingRules,
    providers,
    providerId,
    generationMode,
    resolution = "default",
    hasSound = false,
    imageCount,
    duration,
    aspectRatio,
    inputVideoDuration = 0,
    billingOutputDuration,
    quality,
    charCount,
    maxTokens,
    videoEnhanceCoefficient = 1,
  } = options;

  if (!pricingRules || !providerId) return 0;

  const list = providers ?? [];
  const { provider: unifiedProvider, model } = getProviderCreditsInfo(
    list,
    providerId,
    generationMode,
    quality,
  );

  const rule = findPricingRule(
    pricingRules,
    unifiedProvider,
    model,
    generationMode,
    resolution,
    hasSound,
  );

  if (!rule) return 100;

  let costCents = 100;
  switch (rule.unitType) {
    case "per_task":
      costCents = rule.creditsPerUnit;
      break;
    case "per_item":
      costCents = rule.creditsPerUnit * (imageCount ?? 1);
      break;
    case "per_second":
      costCents =
        rule.creditsPerUnit *
        (providerId === "kling-v4-video"
          ? klingV4BillableSeconds({
              mode: generationMode,
              duration,
              inputVideoDuration,
            })
          : (duration ?? 5));
      break;
    case "per_million_tokens": {
      // 公式：tokens = (输入视频时长 + 输出时长) × 宽 × 高 × 24fps / 1024
      // 积分  = tokens / 1_000_000 × creditsPerUnit
      // 2.0 系用 SEEDANCE20_DIMENSIONS；2.5 用 SEEDANCE25_DIMENSIONS
      // 2.5 首帧/首尾帧 API 仅支持 adaptive，预估与后端 hold 对齐
      const billingAspectRatio =
        SEEDANCE25_PROVIDER_IDS.has(providerId) &&
        generationMode === "image-to-video"
          ? "adaptive"
          : (aspectRatio ?? "16:9");
      const dims = getSeedanceDimensions(
        providerId,
        resolution,
        billingAspectRatio,
      );
      const outputDuration = billingOutputDuration ?? duration ?? 5;
      const tokens =
        ((inputVideoDuration + outputDuration) * dims.w * dims.h * 24) / 1024;
      costCents = Math.ceil((tokens / 1_000_000) * rule.creditsPerUnit);
      break;
    }
    case "per_character_tier": {
      if (!rule.tierConfig?.tiers?.length) {
        // 与后端 calculateCost 缺 tier_config 兜底一致（1 积分）
        costCents = 100;
        break;
      }
      costCents = resolveCharacterTierCreditsCents(
        charCount ?? 0,
        rule.tierConfig,
      );
      break;
    }
    case "per_minimax_h3": {
      // 与后端 CreditsPricingService.per_minimax_h3 / minimax-h3-pricing.ts 一致
      costCents = calculateMinimaxH3CreditsCents({
        resolution,
        durationSeconds: duration ?? 5,
        inputVideoSeconds: inputVideoDuration || 0,
        billableImageCount: imageCount ?? 0,
        creditsPerUnit: rule.creditsPerUnit,
      });
      break;
    }
    case "per_llm_tokens": {
      // 与后端 LLM hold 对齐：input ≈ ceil(prompt.length / 2) + 图张数×1024
      // 勿复用 per_million_tokens（Seedance W×H×fps）
      const inputTokens =
        Math.ceil((charCount ?? 0) / 2) + (imageCount ?? 0) * 1024;
      const outputTokens =
        typeof maxTokens === "number" &&
        Number.isFinite(maxTokens) &&
        maxTokens > 0
          ? maxTokens
          : 8192;
      costCents =
        (inputTokens / 1_000_000) * rule.creditsPerUnit +
        (outputTokens / 1_000_000) *
          (rule.tierConfig?.outputCreditsPerMillion ?? 0);
      break;
    }
    case "per_video_enhance":
    case "per_video_interpolation": {
      const durationSec = duration ?? 0;
      costCents = Math.ceil(
        (durationSec / 60) * rule.creditsPerUnit * videoEnhanceCoefficient,
      );
      break;
    }
    default:
      costCents = rule.creditsPerUnit;
  }

  return Math.ceil(costCents / 100) * 100;
}
