import { DEFAULT_LIP_VOICE_EMOTION_EXT } from "@canvas/lib/lipVoiceEmotion";

/**
 * 画布节点操作区草稿 ↔ node.data
 *
 * 操作区的 prompt / 模型 / 属性目前以组件 local state 为编辑源。
 * React Flow `onlyRenderVisibleElements` 会在节点移出视口时卸载组件，
 * 再进入视口时从 node.data 重新 useState。若草稿没写回 data：
 * 1. 重挂载得到旧值或空值
 * 2. 各节点初始化 effect 把空属性填成 provider 第一项
 * 3. NodeOperationPanel 的 provider 自动修正 effect 再跑一遍
 * 于是用户看到「选项恢复成选择前」。
 *
 * 本模块只负责「settled 草稿 → 相对 data 的增量 patch」。
 * prompt 默认不进入 patch（避免每个按键 setNodes），卸载/失焦时再带上。
 *
 * 收紧规则：
 * - data 里没有的隐式默认值（false / Auto）不写回，避免节点进视口就脏保存
 * - omitKeys 用于自动修正/连线降级：只改 local，不固化进 data
 */

export function isNodeOperationDraftSettled(
  provider: string | undefined | null,
): boolean {
  return typeof provider === "string" && provider.trim() !== "";
}

function hasStoredValue(
  current: Record<string, unknown> | null | undefined,
  key: string,
): boolean {
  return !!current && Object.prototype.hasOwnProperty.call(current, key);
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    left &&
    right &&
    typeof left === "object" &&
    typeof right === "object"
  ) {
    try {
      return JSON.stringify(left) === JSON.stringify(right);
    } catch {
      return false;
    }
  }
  return false;
}

function shouldIncludeDraftValue(key: string, value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value === "string" && value.trim() === "" && key !== "prompt") {
    return false;
  }
  if (key === "videoDuration" && (typeof value !== "number" || value <= 0)) {
    return false;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return false;
  return true;
}

/** data 里没有、又等于组件 useState 缺省值时，不要当成用户选择写回 */
function isImplicitUnstoredDefault(
  current: Record<string, unknown> | null | undefined,
  key: string,
  value: unknown,
): boolean {
  if (hasStoredValue(current, key)) return false;
  if (key === "hasSound" && value === false) return true;
  if (key === "videoDraftMode" && value === false) return true;
  if (key === "videoResolutionBeforeDraft" && value === null) return true;
  if (key === "imageCount" && value === 1) return true;
  if (key === "prompt" && value === "") return true;
  if (key === "genre" && value === "0") return true;
  if (
    key === "lipVoiceExt" &&
    valuesEqual(value, DEFAULT_LIP_VOICE_EMOTION_EXT)
  ) {
    return true;
  }
  if (
    key === "lipSyncVoiceId" &&
    typeof value === "string" &&
    value.trim().toLowerCase() === "auto"
  ) {
    return true;
  }
  return false;
}

export function pickChangedNodeData(
  current: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>,
): Record<string, unknown> | null {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!shouldIncludeDraftValue(key, value)) continue;
    if (isImplicitUnstoredDefault(current, key, value)) continue;
    if (!valuesEqual(current?.[key], value)) {
      next[key] = value;
    }
  }
  return Object.keys(next).length > 0 ? next : null;
}

export interface NodeOperationDraftInput {
  provider: string | undefined;
  config?: Record<string, unknown>;
  prompt?: string;
  includePrompt?: boolean;
  /** 自动修正/连线降级字段：不写入 node.data */
  omitKeys?: readonly string[];
}

/**
 * 计算应写入 node.data 的增量。
 * provider 未 settled 时返回 null，避免空字符串抢在初始化 effect 之前落地。
 */
export function resolveNodeOperationDraftUpdates(
  currentData: Record<string, unknown> | null | undefined,
  input: NodeOperationDraftInput,
): Record<string, unknown> | null {
  const omit = new Set(input.omitKeys ?? []);
  const settledProvider = omit.has("provider")
    ? (currentData?.provider as string | undefined)
    : input.provider;
  const providerSettled =
    isNodeOperationDraftSettled(input.provider) ||
    isNodeOperationDraftSettled(settledProvider);

  const config = { ...(input.config ?? {}) };
  for (const key of omit) {
    delete config[key];
  }

  const patch: Record<string, unknown> = { ...config };
  if (!omit.has("provider") && isNodeOperationDraftSettled(input.provider)) {
    patch.provider = input.provider;
  }
  if (input.includePrompt) {
    patch.prompt = (input.prompt ?? "").trim();
  }

  // provider 尚未 settled 时仍允许卸载 flush 非空 prompt / 用户改过的属性，
  // 否则虚拟化卸载会把「还没选模型但已经写了提示词」的草稿丢掉。
  if (!providerSettled && !input.includePrompt) {
    return null;
  }

  return pickChangedNodeData(currentData, patch);
}
