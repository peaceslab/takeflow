/**
 * Seedance 2.5 样片模式纯函数：可用性、有效期、正片按钮状态、角标文案键、正片积分、正片节点数据。
 * 数据形状与后端 seedance25-draft.ts 的 SeedanceDraftItemSummary 一致。
 */
import type { PricingRule } from "@canvas/lib/api/credits";
import {
  estimateCreditsCents,
  findPricingRule,
  getProviderCreditsInfo,
} from "@canvas/lib/creditsPricing";
import type { MediaObject } from "@canvas/lib/result-parser";
import type { ApiProviderInfo } from "@canvas/types/api";

export type SeedanceDraftChannel = "official" | "subsidized";

export type SeedanceDraftMedia =
  | {
      stage: "draft";
      taskId: string;
      channel: SeedanceDraftChannel;
      providerId: string;
      mode: string;
      hasSound: boolean;
      hasInputVideo: boolean;
      inputVideoDuration: number;
      actualDuration?: number;
      actualRatio?: string;
      requestedDuration: number;
      requestedRatio: string;
      expiresAt: string;
      upgradable?: boolean;
    }
  | {
      stage: "final";
      channel: SeedanceDraftChannel;
      providerId: string;
      sourceTaskId: string;
    };

type SeedanceDraftStageMedia = Extract<SeedanceDraftMedia, { stage: "draft" }>;

export const SEEDANCE_DRAFT_RESOLUTION = "480p";
const SEEDANCE_FINAL_RESOLUTION = "1080p";
/** 样片 duration=-1 且无实际时长时，正片按官方上限计费（与后端一致） */
const SEEDANCE_FINAL_FALLBACK_DURATION_SECONDS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const SEEDANCE_DRAFT_PROVIDER_IDS: ReadonlySet<string> = new Set([
  "jimeng-seedance-2.5",
  "dawnload-seedance-2.5",
]);
/** video-edit / video-extend 待实测通过后再开放 */
const SEEDANCE_DRAFT_DEFAULT_MODES: readonly string[] = [
  "text-to-video",
  "image-to-video",
  "multi-image-reference",
  "video-to-video",
];

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function isChannel(value: unknown): value is SeedanceDraftChannel {
  return value === "official" || value === "subsidized";
}

/** 结构不合法时返回 undefined；只保留前端字段，丢弃 model、upstreamDraftTaskId 等 */
export function normalizeSeedanceDraftMedia(
  value: unknown,
): SeedanceDraftMedia | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  if (!isChannel(raw.channel) || !isNonEmptyString(raw.providerId)) {
    return undefined;
  }

  if (raw.stage === "final") {
    if (!isNonEmptyString(raw.sourceTaskId)) return undefined;
    return {
      stage: "final",
      channel: raw.channel,
      providerId: raw.providerId,
      sourceTaskId: raw.sourceTaskId,
    };
  }

  if (raw.stage !== "draft") return undefined;
  if (
    !isNonEmptyString(raw.taskId) ||
    !isNonEmptyString(raw.mode) ||
    typeof raw.hasSound !== "boolean" ||
    typeof raw.hasInputVideo !== "boolean" ||
    !isFiniteNumber(raw.inputVideoDuration) ||
    !isFiniteNumber(raw.requestedDuration) ||
    typeof raw.requestedRatio !== "string" ||
    !isNonEmptyString(raw.expiresAt)
  ) {
    return undefined;
  }

  const draft: SeedanceDraftStageMedia = {
    stage: "draft",
    taskId: raw.taskId,
    channel: raw.channel,
    providerId: raw.providerId,
    mode: raw.mode,
    hasSound: raw.hasSound,
    hasInputVideo: raw.hasInputVideo,
    inputVideoDuration: raw.inputVideoDuration,
    requestedDuration: raw.requestedDuration,
    requestedRatio: raw.requestedRatio,
    expiresAt: raw.expiresAt,
  };
  if (isFiniteNumber(raw.actualDuration)) draft.actualDuration = raw.actualDuration;
  if (typeof raw.actualRatio === "string") draft.actualRatio = raw.actualRatio;
  if (typeof raw.upgradable === "boolean") draft.upgradable = raw.upgradable;
  return draft;
}

export function isDraftModeAvailable(
  provider: ApiProviderInfo | undefined,
  mode: string,
): boolean {
  if (!provider || provider.supportsDraftMode !== true) return false;
  if (!SEEDANCE_DRAFT_PROVIDER_IDS.has(provider.id)) return false;
  const modes: readonly string[] =
    provider.draftSupportedModes ?? SEEDANCE_DRAFT_DEFAULT_MODES;
  return modes.includes(mode);
}

/**
 * 剩余不足 1 天为 today；到期时刻及之后（含无法解析的时间）为 expired。
 * 其余按天向上取整：刚生成的 14 天样片显示 14 天，不随分钟级时钟误差跳到 13 天。
 */
export function resolveDraftExpiry(
  expiresAt: string,
  now: number,
): { state: "active" | "today" | "expired"; daysLeft: number } {
  const expiresAtMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresAtMs) || now >= expiresAtMs) {
    return { state: "expired", daysLeft: 0 };
  }
  const remainingMs = expiresAtMs - now;
  if (remainingMs < DAY_MS) return { state: "today", daysLeft: 0 };
  return { state: "active", daysLeft: Math.ceil(remainingMs / DAY_MS) };
}

/**
 * 工具栏「生成正片」操作的视频：与画质增强一致取主展示位（第一条）。
 * 展开态点选其他结果会把它重排到第一条，所以第一条即当前选中项。
 */
export function pickDraftActionMedia(videoObjects: readonly MediaObject[]): MediaObject | null {
  return videoObjects[0] ?? null;
}

/** 后端只接受 upgradable === true，缺省按不可升级处理 */
export function resolveDraftFinalAction(
  media: MediaObject,
  now: number,
  isReadOnly: boolean,
): "hidden" | "enabled" | "expired" | "notUpgradable" {
  const meta = media.seedanceDraft;
  if (!meta || meta.stage !== "draft" || isReadOnly) return "hidden";
  if (resolveDraftExpiry(meta.expiresAt, now).state === "expired") {
    return "expired";
  }
  if (meta.upgradable !== true) return "notUpgradable";
  return "enabled";
}

export function draftBadgeLabelKey(
  meta: SeedanceDraftMedia,
): "officialDraft" | "subsidizedDraft" | "officialFinal" | "subsidizedFinal" {
  if (meta.stage === "draft") {
    return meta.channel === "official" ? "officialDraft" : "subsidizedDraft";
  }
  return meta.channel === "official" ? "officialFinal" : "subsidizedFinal";
}

/** 计费参数优先级与后端 resolveSeedanceFinalBilling 一致；无定价数据或无匹配规则时返回 null */
export function estimateDraftFinalCents(
  meta: SeedanceDraftStageMedia,
  ctx: { providers: ApiProviderInfo[]; pricingRules: PricingRule[] },
): number | null {
  if (ctx.pricingRules.length === 0) return null;

  const { provider, model } = getProviderCreditsInfo(
    ctx.providers,
    meta.providerId,
    meta.mode,
  );
  const rule = findPricingRule(
    ctx.pricingRules,
    provider,
    model,
    meta.mode,
    SEEDANCE_FINAL_RESOLUTION,
    meta.hasSound,
  );
  if (!rule) return null;

  const duration = isPositiveNumber(meta.actualDuration)
    ? meta.actualDuration
    : isPositiveNumber(meta.requestedDuration)
      ? meta.requestedDuration
      : SEEDANCE_FINAL_FALLBACK_DURATION_SECONDS;
  const aspectRatio = isNonEmptyString(meta.actualRatio)
    ? meta.actualRatio
    : meta.requestedRatio;

  return estimateCreditsCents({
    pricingRules: ctx.pricingRules,
    providers: ctx.providers,
    providerId: meta.providerId,
    generationMode: meta.mode,
    resolution: SEEDANCE_FINAL_RESOLUTION,
    hasSound: meta.hasSound,
    duration,
    aspectRatio,
    inputVideoDuration: meta.inputVideoDuration,
  });
}

/**
 * 开关打开时锁 480p 并记住原分辨率；关闭时恢复原分辨率（没记住时保持当前值）。
 * 已打开时再次打开不覆盖记住的原值。
 */
export function resolveDraftModeResolution(
  prev: { resolution: string; resolutionBeforeDraft?: string | null },
  draftOn: boolean,
): { resolution: string; resolutionBeforeDraft: string | null } {
  const remembered = isNonEmptyString(prev.resolutionBeforeDraft)
    ? prev.resolutionBeforeDraft
    : null;
  if (draftOn) {
    return {
      resolution: SEEDANCE_DRAFT_RESOLUTION,
      resolutionBeforeDraft:
        remembered && prev.resolution === SEEDANCE_DRAFT_RESOLUTION
          ? remembered
          : prev.resolution,
    };
  }
  return { resolution: remembered ?? prev.resolution, resolutionBeforeDraft: null };
}

function resolveDraftChannel(providerId: string): SeedanceDraftChannel | null {
  if (providerId === "jimeng-seedance-2.5") return "official";
  if (providerId === "dawnload-seedance-2.5") return "subsidized";
  return null;
}

/** 素材库角标的 flow.seedanceDraft.* 文案键；普通素材返回 null，渠道未知时只区分样片 / 正片 */
export function assetDraftBadgeKey(asset: {
  draft_stage?: "draft" | "final" | null;
  provider?: string | null;
}): string | null {
  const stage = asset.draft_stage;
  if (stage !== "draft" && stage !== "final") return null;
  const channel = asset.provider ? resolveDraftChannel(asset.provider) : null;
  if (!channel) return `asset.${stage}`;
  return `badge.${channel}${stage === "draft" ? "Draft" : "Final"}`;
}

/** 参数面板用当前节点参数预估正片积分：把当前时长与比例当作样片实际值 */
export function estimateDraftModeFinalCents(
  params: {
    providerId: string;
    mode: string;
    hasSound: boolean;
    duration: number;
    aspectRatio: string;
    inputVideoDuration: number;
  },
  ctx: { providers: ApiProviderInfo[]; pricingRules: PricingRule[] },
): number | null {
  const channel = resolveDraftChannel(params.providerId);
  if (!channel) return null;
  return estimateDraftFinalCents(
    {
      stage: "draft",
      taskId: "",
      channel,
      providerId: params.providerId,
      mode: params.mode,
      hasSound: params.hasSound,
      hasInputVideo: params.inputVideoDuration > 0,
      inputVideoDuration: params.inputVideoDuration,
      requestedDuration: params.duration,
      requestedRatio: params.aspectRatio,
      actualDuration: params.duration,
      actualRatio: params.aspectRatio,
      expiresAt: "",
    },
    ctx,
  );
}

export interface SeedanceDraftFinalNodeData {
  sourceNodeId: string;
  sourceTaskId: string;
  providerId: string;
  channel: SeedanceDraftChannel;
  prompt: string;
  billing: SeedanceDraftStageMedia;
}

/** 读取节点 data.seedanceDraftFinal；结构不合法时返回 undefined（按普通视频节点处理） */
export function readSeedanceDraftFinalData(
  data: unknown,
): SeedanceDraftFinalNodeData | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const raw = (data as Record<string, unknown>).seedanceDraftFinal;
  if (typeof raw !== "object" || raw === null) return undefined;
  const value = raw as Record<string, unknown>;
  const billing = normalizeSeedanceDraftMedia(value.billing);
  if (
    !isNonEmptyString(value.sourceNodeId) ||
    !isNonEmptyString(value.sourceTaskId) ||
    !isNonEmptyString(value.providerId) ||
    !isChannel(value.channel) ||
    typeof value.prompt !== "string" ||
    billing?.stage !== "draft"
  ) {
    return undefined;
  }
  return {
    sourceNodeId: value.sourceNodeId,
    sourceTaskId: value.sourceTaskId,
    providerId: value.providerId,
    channel: value.channel,
    prompt: value.prompt,
    billing,
  };
}

/** 画布中是否已有连回该样片节点、且基于同一条样片的正片节点 */
export function hasExistingFinalNode(
  nodes: readonly { id: string; data?: unknown }[],
  edges: readonly { source: string; target: string }[],
  sourceNodeId: string,
  sourceTaskId: string,
): boolean {
  const targets = new Set(
    edges.filter((edge) => edge.source === sourceNodeId).map((edge) => edge.target),
  );
  return nodes.some(
    (node) =>
      targets.has(node.id) &&
      readSeedanceDraftFinalData(node.data)?.sourceTaskId === sourceTaskId,
  );
}

/** finalNameSuffix 由调用方翻译后传入；media 不是样片时抛错 */
export function buildDraftFinalNodeData(input: {
  sourceNodeId: string;
  sourceNodeName: string;
  prompt: string;
  media: MediaObject;
  finalNameSuffix: string;
}): { name: string; seedanceDraftFinal: SeedanceDraftFinalNodeData; provider: string } {
  const meta = input.media.seedanceDraft;
  if (!meta || meta.stage !== "draft") {
    throw new Error("buildDraftFinalNodeData: media is not a Seedance draft");
  }
  return {
    name: `${input.sourceNodeName} · ${input.finalNameSuffix}`,
    seedanceDraftFinal: {
      sourceNodeId: input.sourceNodeId,
      sourceTaskId: meta.taskId,
      providerId: meta.providerId,
      channel: meta.channel,
      prompt: input.prompt,
      billing: { ...meta },
    },
    provider: meta.providerId,
  };
}
