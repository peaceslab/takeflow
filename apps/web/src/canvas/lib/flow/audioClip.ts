import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";

export const AUDIO_CLIP_MIN_DURATION_SEC = 0.1;
export const AUDIO_CLIP_LARGE_FILE_BYTES = 100 * 1024 * 1024;
export const AUDIO_CLIP_RESULT_NODE_TYPE = "processedAudioNode" as const;
export const AUDIO_CLIP_WAVEFORM_PX_PER_SECOND = 48;
export const AUDIO_CLIP_WAVEFORM_VISIBLE_SECONDS = 10;
export const AUDIO_CLIP_WAVEFORM_MIN_WIDTH_PX = 160;
export const AUDIO_CLIP_DEFAULT_SELECTION_SEC = 3;

export type AudioClipRange = { start: number; end: number };
export type AudioClipParams = {
  trimStart: number;
  trimEnd: number;
  duration: number;
};

export type AudioWaveformLayout = {
  contentWidthPx: number;
  viewportWidthPx: number;
};

export function resolveAudioWaveformLayout(duration: number): AudioWaveformLayout {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const contentWidthPx = Math.max(
    Math.round(safeDuration * AUDIO_CLIP_WAVEFORM_PX_PER_SECOND),
    AUDIO_CLIP_WAVEFORM_MIN_WIDTH_PX,
  );
  const maxViewportPx =
    AUDIO_CLIP_WAVEFORM_VISIBLE_SECONDS * AUDIO_CLIP_WAVEFORM_PX_PER_SECOND;
  return {
    contentWidthPx,
    viewportWidthPx: Math.min(contentWidthPx, maxViewportPx),
  };
}

export function isAudioWaveformScrollable(layout: AudioWaveformLayout): boolean {
  return layout.contentWidthPx > layout.viewportWidthPx;
}

export function formatAudioClipDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0.0s";
  return `${seconds.toFixed(1)}s`;
}

export function formatAudioClipNodeName(
  clippedDuration: number,
  t?: CanvasToolsT,
): string {
  const duration = formatAudioClipDuration(clippedDuration);
  return canvasText(t, "names.audioClip", `裁剪结果 (${duration})`, { duration });
}

export function formatAudioClipSelectionDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0.00s";
  return `${seconds.toFixed(2)}s`;
}

export function clampAudioClipRange(
  duration: number,
  start: number,
  end: number,
): AudioClipRange {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  let nextStart = Number.isFinite(start) ? start : 0;
  let nextEnd = Number.isFinite(end) ? end : safeDuration;
  nextStart = Math.min(Math.max(0, nextStart), safeDuration);
  nextEnd = Math.min(Math.max(0, nextEnd), safeDuration);
  if (nextEnd < nextStart) {
    const swap = nextStart;
    nextStart = nextEnd;
    nextEnd = swap;
  }
  if (
    safeDuration >= AUDIO_CLIP_MIN_DURATION_SEC &&
    nextEnd - nextStart < AUDIO_CLIP_MIN_DURATION_SEC
  ) {
    if (nextStart + AUDIO_CLIP_MIN_DURATION_SEC <= safeDuration) {
      nextEnd = nextStart + AUDIO_CLIP_MIN_DURATION_SEC;
    } else {
      nextStart = Math.max(0, safeDuration - AUDIO_CLIP_MIN_DURATION_SEC);
      nextEnd = safeDuration;
    }
  }
  return { start: nextStart, end: nextEnd };
}

export function resolveAudioClipDefaultRange(duration: number): AudioClipRange {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (safeDuration <= 0) return { start: 0, end: 0 };
  const length = Math.min(safeDuration, AUDIO_CLIP_DEFAULT_SELECTION_SEC);
  const start = Math.max(0, (safeDuration - length) / 2);
  return clampAudioClipRange(safeDuration, start, start + length);
}

export function isAudioClipRangeValid(
  duration: number,
  range: AudioClipRange,
): boolean {
  if (!Number.isFinite(duration) || duration < AUDIO_CLIP_MIN_DURATION_SEC) {
    return false;
  }
  const clamped = clampAudioClipRange(duration, range.start, range.end);
  return clamped.end - clamped.start >= AUDIO_CLIP_MIN_DURATION_SEC - 1e-6;
}

export function clientXToAudioTime(
  clientX: number,
  trackLeft: number,
  trackWidth: number,
  duration: number,
): number {
  if (!(trackWidth > 0) || !(duration > 0)) return 0;
  const ratio = Math.min(1, Math.max(0, (clientX - trackLeft) / trackWidth));
  return ratio * duration;
}

export function createAudioClipResultNodeData(
  name: string,
  clipParams: AudioClipParams,
) {
  return {
    name,
    status: "pending" as const,
    clipParams,
  };
}

export function isAudioProcessStalePending(
  data: {
    status?: unknown;
    result?: unknown;
    task_id?: unknown;
    clipParams?: unknown;
    adjustParams?: unknown;
  },
  processInFlight: boolean,
): boolean {
  if (processInFlight) return false;
  if (data.result) return false;
  if (typeof data.task_id === "string" && data.task_id.length > 0) return false;
  const hasClip = Boolean(data.clipParams && typeof data.clipParams === "object");
  const hasAdjust = Boolean(
    data.adjustParams && typeof data.adjustParams === "object",
  );
  if (!hasClip && !hasAdjust) return false;
  return data.status === "pending" || data.status === "processing";
}

export function staleAudioProcessPendingError(
  data: { clipParams?: unknown; adjustParams?: unknown },
  t?: CanvasToolsT,
): string {
  if (data.adjustParams && typeof data.adjustParams === "object") {
    return canvasText(t, "audioAdjust.pending", "调声未完成，请重新处理");
  }
  return canvasText(t, "audioClip.pending", "裁剪未完成，请重新裁切");
}

export function resolveAudioClipErrorMessage(
  error: unknown,
  t?: CanvasToolsT,
): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "AUDIO_PROCESS_GRAPH_MISSING") {
    return canvasText(t, "audioClip.deleted", "音频节点已删除，已取消");
  }
  if (
    message.startsWith("AUDIO_PROCESS_DOWNLOAD_HTTP_") ||
    message.startsWith("VIDEO_CLIP_DOWNLOAD_HTTP_") ||
    message.toLowerCase().includes("download")
  ) {
    return canvasText(t, "audioClip.download", "源音频下载失败");
  }
  if (message === "无法创建结果节点") {
    return canvasText(t, "toast.noResultNode", message);
  }
  if (message === "无法开始处理") {
    return canvasText(t, "toast.audioProcessStartFailed", message);
  }
  if (message === "AUDIO_DECODE_FAILED") {
    return canvasText(t, "audioClip.decode", "当前音频无法解码");
  }
  return message || canvasText(t, "audioClip.failed", "音频裁剪失败");
}
