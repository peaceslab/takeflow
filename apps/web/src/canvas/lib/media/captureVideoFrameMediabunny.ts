import { ALL_FORMATS, BlobSource, CanvasSink, Input, UrlSource } from "mediabunny";
import { downloadFile, getOssAccessibleUrl } from "@canvas/lib/api/oss";
import {
  canvasToJpegBlob,
  resolveVideoFrameCaptureTime,
  VIDEO_FRAME_CAPTURE_EPSILON_SEC,
  type VideoFrameCaptureMode,
} from "@canvas/lib/flow/videoFrameCapture";

export type VideoFrameMediabunnyInput = {
  getPrimaryVideoTrack(): Promise<{
    computeDuration(): Promise<number>;
    getDurationFromMetadata(): Promise<number | null>;
    getFirstTimestamp?: () => Promise<number>;
  } | null>;
  dispose(): void;
};

export type VideoFrameCanvasSinkLike = {
  getCanvas(timestamp: number): Promise<{
    canvas: HTMLCanvasElement | OffscreenCanvas;
  } | null>;
};

export type CaptureVideoFrameMediabunnyDeps = {
  createInput?: (source: { url?: string; blob?: Blob }) => VideoFrameMediabunnyInput;
  createCanvasSink?: (
    track: NonNullable<
      Awaited<ReturnType<VideoFrameMediabunnyInput["getPrimaryVideoTrack"]>>
    >,
  ) => VideoFrameCanvasSinkLike;
  getAccessibleUrl?: (url: string) => Promise<string>;
  downloadBlob?: (url: string) => Promise<Blob>;
};

function defaultCreateInput(source: {
  url?: string;
  blob?: Blob;
}): VideoFrameMediabunnyInput {
  if (source.blob) {
    return new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(source.blob),
    });
  }
  if (!source.url) {
    throw new Error("VIDEO_FRAME_CAPTURE_NO_SOURCE");
  }
  return new Input({
    formats: ALL_FORMATS,
    source: new UrlSource(source.url),
  });
}

async function downloadVideoSourceBlob(url: string): Promise<Blob> {
  let accessibleUrl = url;
  try {
    accessibleUrl = (await getOssAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }
  try {
    const response = await fetch(accessibleUrl, {
      mode: "cors",
      credentials: "omit",
    });
    if (!response.ok) {
      throw new Error(`VIDEO_FRAME_CAPTURE_DOWNLOAD_HTTP_${response.status}`);
    }
    return response.blob();
  } catch {
    return downloadFile(url);
  }
}

function defaultCreateCanvasSink(
  track: NonNullable<
    Awaited<ReturnType<VideoFrameMediabunnyInput["getPrimaryVideoTrack"]>>
  >,
): VideoFrameCanvasSinkLike {
  return new CanvasSink(
    track as unknown as ConstructorParameters<typeof CanvasSink>[0],
  );
}

type VideoFrameTrack = NonNullable<
  Awaited<ReturnType<VideoFrameMediabunnyInput["getPrimaryVideoTrack"]>>
>;

async function resolveTrackDuration(track: VideoFrameTrack): Promise<number | null> {
  const metadataDuration = await track.getDurationFromMetadata();
  if (typeof metadataDuration === "number" && metadataDuration > 0) {
    return metadataDuration;
  }
  const computed = await track.computeDuration();
  return typeof computed === "number" && computed > 0 ? computed : null;
}

async function resolveFirstPacketTime(track: VideoFrameTrack): Promise<number | null> {
  if (typeof track.getFirstTimestamp !== "function") return null;
  const firstTs = await track.getFirstTimestamp();
  if (typeof firstTs !== "number" || !Number.isFinite(firstTs) || firstTs <= 0) {
    return null;
  }
  return Math.max(VIDEO_FRAME_CAPTURE_EPSILON_SEC, firstTs);
}

async function captureFromInput(
  input: VideoFrameMediabunnyInput,
  mode: VideoFrameCaptureMode,
  currentTime: number | undefined,
  createCanvasSink: NonNullable<CaptureVideoFrameMediabunnyDeps["createCanvasSink"]>,
): Promise<Blob> {
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) {
      throw new Error("VIDEO_FRAME_CAPTURE_NO_VIDEO_TRACK");
    }
    const duration = mode === "last" ? await resolveTrackDuration(track) : null;
    const resolved = resolveVideoFrameCaptureTime({
      mode,
      currentTime,
      duration,
    });
    if (!resolved.ok) {
      throw new Error(
        resolved.reason === "duration_unavailable"
          ? "VIDEO_FRAME_CAPTURE_DURATION_UNAVAILABLE"
          : "VIDEO_FRAME_CAPTURE_CURRENT_TIME_UNAVAILABLE",
      );
    }
    let time = resolved.time;
    if (mode === "first") {
      time = (await resolveFirstPacketTime(track)) ?? time;
    }
    const sink = createCanvasSink(track);
    let wrapped = await sink.getCanvas(time);
    if (!wrapped?.canvas && mode !== "last") {
      const retryTime = await resolveFirstPacketTime(track);
      if (retryTime != null && retryTime !== time) {
        wrapped = await sink.getCanvas(retryTime);
      }
    }
    if (!wrapped?.canvas) {
      throw new Error("VIDEO_FRAME_CAPTURE_NO_FRAME");
    }
    const blob = await canvasToJpegBlob(wrapped.canvas);
    if (!blob) {
      throw new Error("VIDEO_FRAME_CAPTURE_BLOB_FAILED");
    }
    return blob;
  } finally {
    input.dispose();
  }
}

/**
 * 按时间戳从源视频解码一帧。优先签名 URL + UrlSource，失败再下载 Blob。
 */
export async function captureVideoFrameWithMediabunny(
  params: {
    url: string;
    mode: VideoFrameCaptureMode;
    currentTime?: number;
  },
  deps: CaptureVideoFrameMediabunnyDeps = {},
): Promise<Blob> {
  const createInput = deps.createInput ?? defaultCreateInput;
  const createCanvasSink = deps.createCanvasSink ?? defaultCreateCanvasSink;
  const getAccessibleUrl = deps.getAccessibleUrl ?? getOssAccessibleUrl;
  const downloadBlob = deps.downloadBlob ?? downloadVideoSourceBlob;

  let accessibleUrl = params.url;
  try {
    accessibleUrl = (await getAccessibleUrl(params.url)) || params.url;
  } catch {
    accessibleUrl = params.url;
  }

  try {
    return await captureFromInput(
      createInput({ url: accessibleUrl }),
      params.mode,
      params.currentTime,
      createCanvasSink,
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "VIDEO_FRAME_CAPTURE_CURRENT_TIME_UNAVAILABLE" ||
        error.message === "VIDEO_FRAME_CAPTURE_NO_VIDEO_TRACK")
    ) {
      throw error;
    }
    const blob = await downloadBlob(params.url);
    return captureFromInput(
      createInput({ blob }),
      params.mode,
      params.currentTime,
      createCanvasSink,
    );
  }
}
