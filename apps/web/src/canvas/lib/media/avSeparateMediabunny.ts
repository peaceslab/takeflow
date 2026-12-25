import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  UrlSource,
  WavOutputFormat,
} from "mediabunny";

/** 按源 URL 缓存「是否有音轨」，避免选中节点时重复探测。失败不写缓存，便于重试。 */
const videoHasAudioTrackByUrl = new Map<string, boolean>();
const videoHasAudioTrackInflight = new Map<string, Promise<boolean>>();

export function peekVideoHasAudioTrackCache(url: string): boolean | null {
  const cached = videoHasAudioTrackByUrl.get(url);
  return cached === undefined ? null : cached;
}

export function rememberVideoHasAudioTrack(url: string, hasAudio: boolean): void {
  videoHasAudioTrackByUrl.set(url, hasAudio);
}

/**
 * `Conversion` 的最小结构约定，便于纯函数校验在测试中注入假数据。
 */
export type ConversionTrackSummary = {
  isValid: boolean;
  utilizedTracks: readonly {
    isVideoTrack(): boolean;
    isAudioTrack(): boolean;
  }[];
};

/**
 * `showWarnings: false` 的前提是调用方自行处理 `isValid` / `discardedTracks`。
 * 输入含浏览器无法解码的编码（HEVC / AV1 / AC-3 等）时，目标轨可能被静默丢弃而
 * 转换仍然「成功」，若不校验就会上传空轨文件并把节点写成 completed。
 */
export function assertConversionKeepsTrack(
  conversion: ConversionTrackSummary,
  kind: "video" | "audio",
): void {
  if (!conversion.isValid) {
    throw new Error(
      kind === "video"
        ? "SILENT_VIDEO_CONVERSION_INVALID"
        : "AUDIO_CONVERSION_INVALID",
    );
  }
  const keepsTrack = conversion.utilizedTracks.some((track) =>
    kind === "video" ? track.isVideoTrack() : track.isAudioTrack(),
  );
  if (!keepsTrack) {
    throw new Error(
      kind === "video" ? "SILENT_VIDEO_TRACK_DISCARDED" : "AUDIO_TRACK_DISCARDED",
    );
  }
}

async function probeInputHasAudioTrack(source: Input): Promise<boolean> {
  try {
    const track = await source.getPrimaryAudioTrack();
    return Boolean(track);
  } finally {
    source.dispose();
  }
}

export async function probeVideoHasAudioTrack(input: Blob): Promise<boolean> {
  return probeInputHasAudioTrack(
    new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(input),
    }),
  );
}

/**
 * 只读容器头判断是否有主音轨（UrlSource 走 Range，不必下完整文件）。
 * 缓存请用原始 OSS URL 作 key（签名 URL 会过期，不能当 cache key）。
 */
export async function probeVideoUrlHasAudioTrack(url: string): Promise<boolean> {
  const inflight = videoHasAudioTrackInflight.get(url);
  if (inflight) return inflight;

  const promise = (async () => {
    const source = new Input({
      formats: ALL_FORMATS,
      source: new UrlSource(url),
    });
    return probeInputHasAudioTrack(source);
  })();

  videoHasAudioTrackInflight.set(url, promise);
  try {
    return await promise;
  } finally {
    videoHasAudioTrackInflight.delete(url);
  }
}

export async function exportSilentVideoBlob(
  input: Blob,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const source = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(input),
  });
  try {
    const target = new BufferTarget();
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });
    const conversion = await Conversion.init({
      input: source,
      output,
      audio: { discard: true },
      showWarnings: false,
    });
    assertConversionKeepsTrack(conversion, "video");
    if (onProgress) conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer) {
      throw new Error("Silent video export produced no output buffer");
    }
    return new Blob([target.buffer], { type: output.format.mimeType });
  } finally {
    source.dispose();
  }
}

export async function exportAudioTrackBlob(
  input: Blob,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; mimeType: string; fileExt: string }> {
  const source = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(input),
  });
  try {
    const audioTrack = await source.getPrimaryAudioTrack();
    if (!audioTrack) {
      throw new Error("NO_AUDIO_TRACK");
    }
    const target = new BufferTarget();
    const output = new Output({
      format: new WavOutputFormat(),
      target,
    });
    const conversion = await Conversion.init({
      input: source,
      output,
      video: { discard: true },
      showWarnings: false,
    });
    assertConversionKeepsTrack(conversion, "audio");
    if (onProgress) conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer) {
      throw new Error("Audio track export produced no output buffer");
    }
    const mimeType = output.format.mimeType || "audio/wav";
    return {
      blob: new Blob([target.buffer], { type: mimeType }),
      mimeType,
      fileExt: "wav",
    };
  } finally {
    source.dispose();
  }
}
