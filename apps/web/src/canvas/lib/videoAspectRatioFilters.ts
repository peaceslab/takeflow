/**
 * 按 provider + 模式过滤可选视频宽高比。
 *
 * MiniMax H3：
 * - 文生：禁止 adaptive
 * - 首尾帧：仅 adaptive
 * - 多模态参考：全部可选
 *
 * Seedance 2.5（官方满血、Flash 满血、补贴版、Flash 补贴版）：
 * - 首尾帧：仅 adaptive（后端强制提交 adaptive）
 * - 其余模式：全部可选（含 adaptive，官方默认）
 *
 * 可灵 4.0 图生视频只接受关键帧，没有 aspect_ratio，比例跟随画面。
 */

import {
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  MINIMAX_H3_PROVIDER_ID,
} from "@canvas/lib/flow/constants";

export type AspectRatioOption = { value: string; label: string };

const ADAPTIVE_ONLY_FIRST_LAST = new Set([
  MINIMAX_H3_PROVIDER_ID,
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
]);

export function filterVideoAspectRatiosForProvider(
  ratios: AspectRatioOption[] | undefined,
  providerId: string | undefined,
  mode: string | undefined,
): AspectRatioOption[] | undefined {
  if (!ratios?.length) return ratios;
  if (!providerId) return ratios;

  if (providerId === MINIMAX_H3_PROVIDER_ID && mode === "text-to-video") {
    return ratios.filter((r) => r.value !== "adaptive");
  }

  if (providerId === "kling-v4-video" && mode === "image-to-video") {
    return [];
  }

  if (ADAPTIVE_ONLY_FIRST_LAST.has(providerId) && mode === "image-to-video") {
    const adaptiveOnly = ratios.filter((r) => r.value === "adaptive");
    return adaptiveOnly.length > 0
      ? adaptiveOnly
      : [{ value: "adaptive", label: "自动" }];
  }

  return ratios;
}
