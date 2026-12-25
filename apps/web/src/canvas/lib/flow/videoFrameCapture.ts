/**
 * 画布视频截取单帧：时间戳、当前帧前置条件、结果节点契约。
 * 不依赖 DOM / mediabunny，便于单测。
 */

export type VideoFrameCaptureMode = "current" | "first" | "last";

export const VIDEO_FRAME_CAPTURE_EPSILON_SEC = 0.001;
export const VIDEO_FRAME_CAPTURE_JPEG_QUALITY = 0.92;
export const VIDEO_FRAME_CAPTURE_RESULT_NODE_TYPE = "processedImageNode" as const;

/** HTMLMediaElement.HAVE_CURRENT_DATA */
export const VIDEO_HAVE_CURRENT_DATA = 2;

export const VIDEO_FRAME_CAPTURE_MESSAGES = {
  noVideo: "没有可截取的视频",
  currentNotReady: "请先播放或拖动进度条后再截取当前帧",
  lastDurationUnavailable: "尚未读到视频时长，暂时无法截取尾帧",
  captureFailed: "截取失败，请稍后重试",
  success: "已生成截取帧节点",
} as const;

const NODE_NAMES: Record<VideoFrameCaptureMode, string> = {
  current: "当前帧",
  first: "首帧",
  last: "尾帧",
};

export function videoFrameCaptureNodeName(
  mode: VideoFrameCaptureMode,
  t?: import("@canvas/lib/flow/canvasToolsI18n").CanvasToolsT,
): string {
  const key =
    mode === "current"
      ? "names.frameCurrent"
      : mode === "first"
        ? "names.frameFirst"
        : "names.frameLast";
  if (!t) return NODE_NAMES[mode];
  return t(key);
}

export function createVideoFrameCaptureNodeData(name: string, result: string) {
  return {
    name,
    status: "completed" as const,
    result,
  };
}

export type VideoFrameCaptureTimeResult =
  | { ok: true; time: number }
  | { ok: false; reason: "duration_unavailable" | "current_time_unavailable" };

export function resolveVideoFrameCaptureTime(input: {
  mode: VideoFrameCaptureMode;
  currentTime?: number;
  duration?: number | null;
}): VideoFrameCaptureTimeResult {
  if (input.mode === "current") {
    const t = input.currentTime;
    if (typeof t !== "number" || !Number.isFinite(t) || t < 0) {
      return { ok: false, reason: "current_time_unavailable" };
    }
    return { ok: true, time: t };
  }

  if (input.mode === "first") {
    return { ok: true, time: VIDEO_FRAME_CAPTURE_EPSILON_SEC };
  }

  const duration = input.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) {
    return { ok: false, reason: "duration_unavailable" };
  }

  return {
    ok: true,
    time: Math.max(
      VIDEO_FRAME_CAPTURE_EPSILON_SEC,
      duration - VIDEO_FRAME_CAPTURE_EPSILON_SEC,
    ),
  };
}

export function canCaptureCurrentFrameFromVideo(video: {
  readyState: number;
  videoWidth: number;
  videoHeight: number;
}): boolean {
  return (
    video.readyState >= VIDEO_HAVE_CURRENT_DATA &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  );
}

export async function canvasToJpegBlob(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<Blob | null> {
  if ("convertToBlob" in canvas && typeof canvas.convertToBlob === "function") {
    try {
      return await canvas.convertToBlob({
        type: "image/jpeg",
        quality: VIDEO_FRAME_CAPTURE_JPEG_QUALITY,
      });
    } catch {
      return null;
    }
  }
  if (!("toBlob" in canvas) || typeof canvas.toBlob !== "function") {
    return null;
  }
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        (blob) => resolve(blob),
        "image/jpeg",
        VIDEO_FRAME_CAPTURE_JPEG_QUALITY,
      );
    } catch {
      // 跨域 video 污染 canvas 后 toBlob 会同步抛 SecurityError
      resolve(null);
    }
  });
}

export async function captureFrameBlobFromVideoElement(
  video: HTMLVideoElement,
): Promise<Blob | null> {
  if (!canCaptureCurrentFrameFromVideo(video)) return null;
  if (!video.paused) video.pause();

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    ctx.drawImage(video, 0, 0);
    return await canvasToJpegBlob(canvas);
  } catch {
    return null;
  }
}
