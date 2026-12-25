export const WAN30_VIDEO_PROVIDER_IDS = new Set(['wan3.0', 'wan3.0-prime']);
export const WAN30_OUTPUT_MAX = 30;
export const WAN30_REF_CLIP_MIN = 1;
export const WAN30_REF_CLIP_MAX = 15;
export const WAN30_REF_TOTAL_MAX = 15;

export const WAN30_TOAST = {
  videoClipRange: '参考视频每段须 1–15 秒',
  videoTotalMax: '参考视频总时长须 ≤ 15 秒',
  audioClipRange: '参考音频每段须 1–15 秒',
  audioTotalMax: '参考音频总时长须 ≤ 15 秒',
  videoDurationPending: '参考视频时长读取中，请稍后再试',
  audioDurationPending: '参考音频时长读取中，请稍后再试',
  inputPlusOutputMax: '输入视频 + 输出时长不能超过 30 秒',
  mixFirstLast: '首尾帧不能和参考素材混用',
} as const;

export function isWan30VideoProvider(id?: string | null): boolean {
  return typeof id === 'string' && WAN30_VIDEO_PROVIDER_IDS.has(id);
}

export function ceilInputVideoSeconds(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.ceil(total);
}

export function resolveWan30BillingSeconds(opts: {
  outputDuration: number;
  inputVideoSeconds?: number;
}): number {
  const output = Number(opts.outputDuration) || 0;
  return ceilInputVideoSeconds(opts.inputVideoSeconds ?? 0) + output;
}

export function resolveWan30MaxOutputDuration(inputVideoSeconds: number): number {
  const input = ceilInputVideoSeconds(inputVideoSeconds);
  if (input <= 0) return WAN30_OUTPUT_MAX;
  return Math.max(0, WAN30_OUTPUT_MAX - input);
}

export function isWan30OutputDurationDisabled(
  outputDuration: number,
  inputVideoSeconds: number,
): boolean {
  return outputDuration > resolveWan30MaxOutputDuration(inputVideoSeconds);
}
