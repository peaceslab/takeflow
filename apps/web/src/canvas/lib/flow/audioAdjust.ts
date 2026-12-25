import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import { AUDIO_CLIP_RESULT_NODE_TYPE } from "@canvas/lib/flow/audioClip";

export const AUDIO_ADJUST_RESULT_NODE_TYPE = AUDIO_CLIP_RESULT_NODE_TYPE;
export const AUDIO_ADJUST_VOLUME_MIN = 0;
export const AUDIO_ADJUST_VOLUME_MAX = 2;
export const AUDIO_ADJUST_SPEED_MIN = 0.5;
export const AUDIO_ADJUST_SPEED_MAX = 2;
export const AUDIO_ADJUST_PITCH_MIN = -12;
export const AUDIO_ADJUST_PITCH_MAX = 12;
export const AUDIO_ADJUST_FADE_MAX_SEC = 5;

export type AudioAdjustParams = {
  volume: number;
  speed: number;
  pitch: number;
  fadeIn: number;
  fadeOut: number;
};

export const DEFAULT_AUDIO_ADJUST_PARAMS: AudioAdjustParams = {
  volume: 1,
  speed: 1,
  pitch: 0,
  fadeIn: 0,
  fadeOut: 0,
};

function clampNumber(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function clampAudioAdjustParams(
  params: Partial<AudioAdjustParams> | undefined,
  duration = 0,
): AudioAdjustParams {
  const fadeMax = Math.min(
    AUDIO_ADJUST_FADE_MAX_SEC,
    Number.isFinite(duration) && duration > 0 ? duration / 2 : AUDIO_ADJUST_FADE_MAX_SEC,
  );
  return {
    volume: clampNumber(
      params?.volume ?? DEFAULT_AUDIO_ADJUST_PARAMS.volume,
      AUDIO_ADJUST_VOLUME_MIN,
      AUDIO_ADJUST_VOLUME_MAX,
      DEFAULT_AUDIO_ADJUST_PARAMS.volume,
    ),
    speed: clampNumber(
      params?.speed ?? DEFAULT_AUDIO_ADJUST_PARAMS.speed,
      AUDIO_ADJUST_SPEED_MIN,
      AUDIO_ADJUST_SPEED_MAX,
      DEFAULT_AUDIO_ADJUST_PARAMS.speed,
    ),
    pitch: clampNumber(
      params?.pitch ?? DEFAULT_AUDIO_ADJUST_PARAMS.pitch,
      AUDIO_ADJUST_PITCH_MIN,
      AUDIO_ADJUST_PITCH_MAX,
      DEFAULT_AUDIO_ADJUST_PARAMS.pitch,
    ),
    fadeIn: clampNumber(params?.fadeIn ?? 0, 0, fadeMax, 0),
    fadeOut: clampNumber(params?.fadeOut ?? 0, 0, fadeMax, 0),
  };
}

export function isAudioAdjustIdentity(params: AudioAdjustParams): boolean {
  return (
    Math.abs(params.volume - 1) < 1e-3 &&
    Math.abs(params.speed - 1) < 1e-3 &&
    Math.abs(params.pitch) < 1e-3 &&
    params.fadeIn < 1e-3 &&
    params.fadeOut < 1e-3
  );
}

export function resolveAudioAdjustDuration(
  sourceDuration: number,
  speed: number,
): number {
  const safeDuration =
    Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration : 0;
  const safeSpeed = clampNumber(
    speed,
    AUDIO_ADJUST_SPEED_MIN,
    AUDIO_ADJUST_SPEED_MAX,
    1,
  );
  return safeDuration / safeSpeed;
}

export function formatAudioAdjustNodeName(t?: CanvasToolsT): string {
  return canvasText(t, "names.audioAdjust", "调声结果");
}

export function createAudioAdjustResultNodeData(
  name: string,
  adjustParams: AudioAdjustParams,
) {
  return {
    name,
    status: "pending" as const,
    adjustParams,
  };
}

export function resolveAudioAdjustErrorMessage(
  error: unknown,
  t?: CanvasToolsT,
): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "AUDIO_PROCESS_GRAPH_MISSING") {
    return canvasText(t, "audioAdjust.deleted", "音频节点已删除，已取消");
  }
  if (
    message.startsWith("AUDIO_PROCESS_DOWNLOAD_HTTP_") ||
    message.startsWith("VIDEO_CLIP_DOWNLOAD_HTTP_") ||
    message.toLowerCase().includes("download")
  ) {
    return canvasText(t, "audioAdjust.download", "源音频下载失败");
  }
  if (message === "无法创建结果节点") {
    return canvasText(t, "toast.noResultNode", message);
  }
  if (message === "无法开始处理") {
    return canvasText(t, "toast.audioProcessStartFailed", message);
  }
  if (message === "AUDIO_DECODE_FAILED") {
    return canvasText(t, "audioAdjust.decode", "当前音频无法解码");
  }
  return message || canvasText(t, "audioAdjust.failed", "音频调声失败");
}
