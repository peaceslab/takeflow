import { ALL_FORMATS, BlobSource, CanvasSink, Input, UrlSource } from "mediabunny";
import { downloadFile, getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { resolveVideoClipFilmstripLayout } from "@canvas/lib/flow/videoClip";
import { canvasToJpegBlob } from "@canvas/lib/flow/videoFrameCapture";

export type FilmstripFrame = { time: number; dataUrl: string };

export type ExtractFilmstripDeps = {
  frameCount?: number;
  /** 胶片条预览高度。设置后按这个高度出图，避免按原片分辨率编码。 */
  previewHeight?: number;
  captureFrame?: (time: number) => Promise<string>;
  onFrame?: (frame: FilmstripFrame) => void;
  getAccessibleUrl?: (url: string) => Promise<string>;
  downloadBlob?: (url: string) => Promise<Blob>;
};

type FilmstripWrappedCanvas = {
  canvas: HTMLCanvasElement | OffscreenCanvas;
};

type FilmstripCanvasSinkLike = {
  getCanvas(timestamp: number): Promise<FilmstripWrappedCanvas | null>;
  canvasesAtTimestamps(
    timestamps: Iterable<number>,
  ): AsyncIterable<FilmstripWrappedCanvas | null>;
};

type FilmstripInput = {
  getPrimaryVideoTrack(): Promise<unknown | null>;
  dispose(): void;
};

export function resolveVideoClipFilmstripTimestamps(
  duration: number,
  count: number = resolveVideoClipFilmstripLayout(duration).frameCount,
): number[] {
  if (!Number.isFinite(duration) || duration <= 0) {
    return [];
  }
  if (count <= 1) {
    return [0];
  }
  const timestamps: number[] = [];
  for (let i = 0; i < count; i++) {
    timestamps.push((i * duration) / (count - 1));
  }
  return timestamps;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
      reader.readAsDataURL(blob);
    });
  }
  const buffer = Buffer.from(await blob.arrayBuffer());
  return `data:${blob.type || "application/octet-stream"};base64,${buffer.toString("base64")}`;
}

async function canvasToJpegDataUrl(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  quality = 0.72,
): Promise<string | null> {
  if ("toDataURL" in canvas && typeof canvas.toDataURL === "function") {
    try {
      return canvas.toDataURL("image/jpeg", quality);
    } catch {
      return null;
    }
  }
  const blob = await canvasToJpegBlob(canvas);
  if (!blob) return null;
  return blobToDataUrl(blob);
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
      throw new Error(`FILMSTRIP_DOWNLOAD_HTTP_${response.status}`);
    }
    return response.blob();
  } catch {
    return downloadFile(url);
  }
}

function createInputFromUrl(url: string): FilmstripInput {
  return new Input({
    formats: ALL_FORMATS,
    source: new UrlSource(url),
  }) as unknown as FilmstripInput;
}

function createInputFromBlob(blob: Blob): FilmstripInput {
  return new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(blob),
  }) as unknown as FilmstripInput;
}

function createCanvasSink(
  track: unknown,
  previewHeight?: number,
): FilmstripCanvasSinkLike {
  const height =
    previewHeight != null && previewHeight > 0
      ? Math.round(previewHeight)
      : undefined;
  return new CanvasSink(
    track as unknown as ConstructorParameters<typeof CanvasSink>[0],
    height ? { height, fit: "contain" } : undefined,
  );
}

async function createSinkFromInput(
  input: FilmstripInput,
  previewHeight?: number,
): Promise<FilmstripCanvasSinkLike> {
  const track = await input.getPrimaryVideoTrack();
  if (!track) {
    throw new Error("FILMSTRIP_NO_VIDEO_TRACK");
  }
  return createCanvasSink(track, previewHeight);
}

type DefaultSinkResult = {
  sink: FilmstripCanvasSinkLike;
  dispose: () => void;
};

async function createDefaultSink(
  url: string,
  deps: ExtractFilmstripDeps,
): Promise<DefaultSinkResult> {
  const getAccessibleUrl = deps.getAccessibleUrl ?? getOssAccessibleUrl;
  const downloadBlob = deps.downloadBlob ?? downloadVideoSourceBlob;

  let accessibleUrl = url;
  try {
    accessibleUrl = (await getAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }

  const input = createInputFromUrl(accessibleUrl);
  try {
    const sink = await createSinkFromInput(input, deps.previewHeight);
    return { sink, dispose: () => input.dispose() };
  } catch {
    input.dispose();
    const blob = await downloadBlob(url);
    const blobInput = createInputFromBlob(blob);
    try {
      const sink = await createSinkFromInput(blobInput, deps.previewHeight);
      return { sink, dispose: () => blobInput.dispose() };
    } catch (error) {
      blobInput.dispose();
      throw error;
    }
  }
}

async function readSinkFrames(
  sink: FilmstripCanvasSinkLike,
  timestamps: number[],
  onFrame?: (frame: FilmstripFrame) => void,
): Promise<FilmstripFrame[]> {
  const frames: FilmstripFrame[] = [];
  let index = 0;
  for await (const wrapped of sink.canvasesAtTimestamps(timestamps)) {
    const time = timestamps[index];
    index += 1;
    if (time == null || !wrapped?.canvas) continue;
    try {
      const dataUrl = await canvasToJpegDataUrl(wrapped.canvas);
      if (!dataUrl) continue;
      const frame = { time, dataUrl };
      frames.push(frame);
      onFrame?.(frame);
    } catch {
      // 单帧失败不丢整条胶片条
    }
  }
  return frames;
}

/**
 * 为视频剪辑胶片条抽取稀疏帧。失败时返回空数组，不抛错，时间轴仍可拖动。
 */
export async function extractVideoFilmstripCanvases(
  url: string,
  duration: number,
  deps: ExtractFilmstripDeps = {},
): Promise<FilmstripFrame[]> {
  const frameCount =
    deps.frameCount ?? resolveVideoClipFilmstripLayout(duration).frameCount;
  const timestamps = resolveVideoClipFilmstripTimestamps(duration, frameCount);
  if (timestamps.length === 0) {
    return [];
  }

  if (deps.captureFrame) {
    const captureFrame = deps.captureFrame;
    const frames: FilmstripFrame[] = [];
    for (const time of timestamps) {
      try {
        const dataUrl = await captureFrame(time);
        const frame = { time, dataUrl };
        frames.push(frame);
        deps.onFrame?.(frame);
      } catch {
        // 单帧失败不丢整条胶片条
      }
    }
    return frames;
  }

  let disposeInput: (() => void) | undefined;
  try {
    const created = await createDefaultSink(url, deps);
    disposeInput = created.dispose;
    return await readSinkFrames(created.sink, timestamps, deps.onFrame);
  } catch {
    return [];
  } finally {
    disposeInput?.();
  }
}
