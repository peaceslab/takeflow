import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";

export const VIDEO_CLIP_MIN_DURATION_SEC = 0.1;
export const VIDEO_CLIP_LARGE_FILE_BYTES = 100 * 1024 * 1024;
export const VIDEO_CLIP_RESULT_NODE_TYPE = "processedVideoNode" as const;

/** 胶片条按秒铺开，不跟节点宽度挂钩。可视窗口约 10 秒（对齐竞品播放列表时间轴）。 */
export const VIDEO_CLIP_FILMSTRIP_PX_PER_SECOND = 48;
export const VIDEO_CLIP_FILMSTRIP_VISIBLE_SECONDS = 10;
export const VIDEO_CLIP_FILMSTRIP_MIN_WIDTH_PX = 160;
export const VIDEO_CLIP_FILMSTRIP_MAX_FRAMES = 80;
export const VIDEO_CLIP_DEFAULT_SELECTION_SEC = 3;

export type VideoClipFilmstripLayout = {
  contentWidthPx: number;
  viewportWidthPx: number;
  frameCount: number;
};

export function resolveVideoClipFilmstripLayout(
  duration: number,
): VideoClipFilmstripLayout {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const contentWidthPx = Math.max(
    Math.round(safeDuration * VIDEO_CLIP_FILMSTRIP_PX_PER_SECOND),
    VIDEO_CLIP_FILMSTRIP_MIN_WIDTH_PX,
  );
  const maxViewportPx =
    VIDEO_CLIP_FILMSTRIP_VISIBLE_SECONDS * VIDEO_CLIP_FILMSTRIP_PX_PER_SECOND;
  const viewportWidthPx = Math.min(contentWidthPx, maxViewportPx);
  const frameCount = Math.min(
    VIDEO_CLIP_FILMSTRIP_MAX_FRAMES,
    Math.max(1, Math.round(contentWidthPx / VIDEO_CLIP_FILMSTRIP_PX_PER_SECOND)),
  );
  return { contentWidthPx, viewportWidthPx, frameCount };
}

export function isVideoClipFilmstripScrollable(
  layout: VideoClipFilmstripLayout,
): boolean {
  return layout.contentWidthPx > layout.viewportWidthPx;
}

export function resolveVideoClipFilmstripScrollState(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
): { canScrollLeft: boolean; canScrollRight: boolean } {
  const left = Number.isFinite(scrollLeft) ? scrollLeft : 0;
  const width = Number.isFinite(scrollWidth) ? scrollWidth : 0;
  const visible = Number.isFinite(clientWidth) ? clientWidth : 0;
  return {
    canScrollLeft: left > 1,
    canScrollRight: left < width - visible - 1,
  };
}

export function resolveVideoClipFilmstripWheelDelta(
  deltaX: number,
  deltaY: number,
): number {
  return Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
}

export function resolveVideoClipFilmstripScrollLeftToCenterTime(params: {
  time: number;
  duration: number;
  contentWidthPx: number;
  viewportWidthPx: number;
}): number {
  const { time, duration, contentWidthPx, viewportWidthPx } = params;
  if (!(duration > 0) || !(contentWidthPx > 0) || !(viewportWidthPx > 0)) {
    return 0;
  }
  const x = (time / duration) * contentWidthPx;
  const maxScroll = Math.max(0, contentWidthPx - viewportWidthPx);
  return Math.min(Math.max(0, x - viewportWidthPx / 2), maxScroll);
}

export function resolveVideoClipFilmstripFollowTime(params: {
  mode: "start" | "end" | "range" | "playhead";
  start: number;
  end: number;
  previousStart: number;
  playhead?: number;
}): number {
  if (params.mode === "end") return params.end;
  if (params.mode === "playhead") {
    return Number.isFinite(params.playhead) ? (params.playhead as number) : params.start;
  }
  if (params.mode === "range" && params.start > params.previousStart + 1e-6) {
    return params.end;
  }
  return params.start;
}

/** 未贴胶片条头尾时竖条在选区外（负值），贴住对应端时收到内侧（正值）。 */
export function resolveVideoClipHandleInsets(params: {
  duration: number;
  start: number;
  end: number;
  contentWidthPx: number;
  insetPx: number;
  edgeEpsilonSec?: number;
}): { startInset: number; endInset: number } {
  const duration = Number.isFinite(params.duration) ? params.duration : 0;
  const start = Number.isFinite(params.start) ? params.start : 0;
  const end = Number.isFinite(params.end) ? params.end : 0;
  const contentWidthPx = Number.isFinite(params.contentWidthPx) ? params.contentWidthPx : 0;
  const insetPx = Number.isFinite(params.insetPx) ? params.insetPx : 0;
  const epsilon = params.edgeEpsilonSec ?? 0.001;
  const atHead = duration > 0 && start <= epsilon;
  const atTail = duration > 0 && end >= duration - epsilon;
  const selectionWidthPx =
    duration > 0 ? Math.max(0, ((end - start) / duration) * contentWidthPx) : 0;
  const inwardInset = Math.min(insetPx, Math.max(0, (selectionWidthPx - 8) / 2));
  return {
    startInset: atHead ? inwardInset : -insetPx,
    endInset: atTail ? inwardInset : -insetPx,
  };
}

export type VideoClipRange = { start: number; end: number };
export type VideoClipParams = {
  trimStart: number;
  trimEnd: number;
  duration: number;
  /** 时间线导出写入，用来和单段剪辑的过期文案分开。 */
  source?: "clip-timeline";
};

export function formatVideoClipDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0.0s";
  return `${seconds.toFixed(1)}s`;
}

export function formatVideoClipNodeName(clippedDuration: number, t?: CanvasToolsT): string {
  const duration = formatVideoClipDuration(clippedDuration);
  return canvasText(t, "names.clip", `剪辑结果 (${duration})`, { duration });
}

export function formatVideoClipSelectionDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0.00s";
  return `${seconds.toFixed(2)}s`;
}

export function resolveVideoClipErrorMessage(error: unknown, t?: CanvasToolsT): string {
  const message = error instanceof Error ? error.message : "";
  if (
    message === "VIDEO_CLIP_GRAPH_MISSING" ||
    message.includes("视频节点已删除")
  ) {
    return canvasText(t, "clip.deleted", "视频节点已删除，已取消");
  }
  if (
    message === "SILENT_VIDEO_CONVERSION_INVALID" ||
    message === "SILENT_VIDEO_TRACK_DISCARDED"
  ) {
    return canvasText(t, "clip.codec", "当前视频编码不支持剪辑");
  }
  if (
    message.startsWith("VIDEO_CLIP_DOWNLOAD_HTTP_") ||
    message.includes("download")
  ) {
    return canvasText(t, "clip.download", "源视频下载失败");
  }
  if (message === "无法创建结果节点") {
    return canvasText(t, "toast.noResultNode", message);
  }
  if (message === "无法开始剪辑") {
    return canvasText(t, "toast.clipStartFailed", message);
  }
  return message || canvasText(t, "clip.failed", "视频剪辑失败");
}

export function clientXToVideoTime(
  clientX: number,
  trackLeft: number,
  trackWidth: number,
  duration: number,
): number {
  if (!(trackWidth > 0) || !(duration > 0)) return 0;
  const ratio = Math.min(1, Math.max(0, (clientX - trackLeft) / trackWidth));
  return ratio * duration;
}

export function clampVideoClipRange(
  duration: number,
  start: number,
  end: number,
): VideoClipRange {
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
    safeDuration >= VIDEO_CLIP_MIN_DURATION_SEC &&
    nextEnd - nextStart < VIDEO_CLIP_MIN_DURATION_SEC
  ) {
    if (nextStart + VIDEO_CLIP_MIN_DURATION_SEC <= safeDuration) {
      nextEnd = nextStart + VIDEO_CLIP_MIN_DURATION_SEC;
    } else {
      nextStart = Math.max(0, safeDuration - VIDEO_CLIP_MIN_DURATION_SEC);
      nextEnd = safeDuration;
    }
  }
  return { start: nextStart, end: nextEnd };
}

export function resolveVideoClipDefaultRange(duration: number): VideoClipRange {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (safeDuration <= 0) return { start: 0, end: 0 };
  const length = Math.min(safeDuration, VIDEO_CLIP_DEFAULT_SELECTION_SEC);
  const start = Math.max(0, (safeDuration - length) / 2);
  return clampVideoClipRange(safeDuration, start, start + length);
}

export function isVideoClipRangeValid(
  duration: number,
  range: VideoClipRange,
): boolean {
  if (!Number.isFinite(duration) || duration < VIDEO_CLIP_MIN_DURATION_SEC) {
    return false;
  }
  const safeDuration = duration;
  let start = Number.isFinite(range.start) ? range.start : 0;
  let end = Number.isFinite(range.end) ? range.end : safeDuration;
  start = Math.min(Math.max(0, start), safeDuration);
  end = Math.min(Math.max(0, end), safeDuration);
  if (end < start) {
    const swap = start;
    start = end;
    end = swap;
  }
  return end - start >= VIDEO_CLIP_MIN_DURATION_SEC - 1e-6;
}

export function createVideoClipResultNodeData(
  name: string,
  clipParams: VideoClipParams,
) {
  return {
    name,
    status: "pending" as const,
    clipParams,
  };
}

export function resolveVideoClipSubmitFailure(context: {
  createdNodeId: string | null;
  assetUrlWritten: boolean;
}): "none" | "remove-node-and-edge" | "keep" {
  if (!context.createdNodeId) return "none";
  return context.assetUrlWritten ? "keep" : "remove-node-and-edge";
}

export function resolveVideoClipNodeChrome(context: {
  selected: boolean;
  showSingle: boolean;
  isReadOnly: boolean;
  hasVideo: boolean;
  isVideoClipMode: boolean;
}): {
  showEntry: boolean;
  showNodeToolbar: boolean;
  showOperationPanel: boolean;
  showResizer: boolean;
} {
  const showNodeToolbar =
    context.showSingle && !context.isReadOnly && context.hasVideo;
  if (context.isVideoClipMode) {
    return {
      showEntry: true,
      showNodeToolbar,
      showOperationPanel: false,
      showResizer: false,
    };
  }
  return {
    showEntry: showNodeToolbar,
    showNodeToolbar,
    showOperationPanel: context.showSingle,
    showResizer: context.selected && !context.isReadOnly,
  };
}

/** 刷新后仍 pending 且本会话没有剪辑锁时，视为过期。in-flight 必须在结果节点挂载前上锁。 */
export function isVideoClipStalePending(
  data: {
    status?: unknown;
    result?: unknown;
    task_id?: unknown;
    clipParams?: unknown;
  },
  clipInFlight: boolean,
): boolean {
  if (clipInFlight) return false;
  if (data.result) return false;
  if (typeof data.task_id === "string" && data.task_id.length > 0) return false;
  if (!data.clipParams || typeof data.clipParams !== "object") return false;
  return data.status === "pending" || data.status === "processing";
}

export function staleClipPendingError(clipParams: unknown, t?: CanvasToolsT): string {
  if (
    clipParams &&
    typeof clipParams === "object" &&
    (clipParams as { source?: unknown }).source === "clip-timeline"
  ) {
    return canvasText(t, "clip.exportPending", "导出未完成，请重新导出");
  }
  return canvasText(t, "clip.clipPending", "剪辑未完成，请重新裁切");
}

export function isVideoClipWebCodecsSupported(
  globals: {
    VideoEncoder?: unknown;
    VideoDecoder?: unknown;
  } = globalThis as { VideoEncoder?: unknown; VideoDecoder?: unknown },
): boolean {
  return typeof globals.VideoEncoder === "function" &&
    typeof globals.VideoDecoder === "function";
}
