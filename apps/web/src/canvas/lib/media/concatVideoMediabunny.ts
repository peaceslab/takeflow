import {
  ALL_FORMATS,
  AudioBufferSource,
  AudioSampleSink,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  VideoSampleSink,
  type AudioSample,
  type InputAudioTrack,
  type InputVideoTrack,
} from "mediabunny";
import type { ClipTimelineSegment } from "@canvas/lib/flow/clipTimeline";
import { isVideoClipWebCodecsSupported } from "@canvas/lib/flow/videoClip";
import {
  downloadVideoClipSourceBlob,
  trimVideoBlobWithMediabunny,
} from "@canvas/lib/media/trimVideoMediabunny";

export const CLIP_TIMELINE_UNSUPPORTED_MESSAGE = "当前浏览器不支持视频剪辑";
export const CLIP_TIMELINE_SOURCE_UNUSABLE_MESSAGE = "无法使用";

const AAC_SAMPLE_RATES = [48000, 44100, 32000, 24000, 22050, 16000, 8000];

export type ConcatClipTimelineDeps = {
  download?: (url: string) => Promise<Blob>;
  trim?: (blob: Blob, start: number, end: number) => Promise<Blob>;
  join?: (parts: Blob[]) => Promise<Blob>;
};

type OpenedSegment = {
  input: Input;
  video: InputVideoTrack;
  audio: InputAudioTrack | null;
};

async function openSegment(part: Blob): Promise<OpenedSegment> {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(part),
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) unusable();
    const audio = await input.getPrimaryAudioTrack();
    return { input, video, audio };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

function unusable(): never {
  throw new Error(CLIP_TIMELINE_SOURCE_UNUSABLE_MESSAGE);
}

function evenDimension(value: number): number {
  if (!Number.isFinite(value) || value < 2) return 0;
  const rounded = Math.round(value);
  const even = rounded % 2 === 0 ? rounded : rounded + 1;
  return Math.max(2, even);
}

function pickAudioSampleRate(sampleRate: number): number {
  if (AAC_SAMPLE_RATES.includes(sampleRate)) return sampleRate;
  return 48000;
}

function mixSampleIntoBuffer(
  target: AudioBuffer,
  sample: AudioSample,
  origin: number,
): void {
  const source = sample.toAudioBuffer();
  if (source.numberOfChannels < 1 || !(source.sampleRate > 0)) return;
  const startFrame = Math.round((sample.timestamp - origin) * target.sampleRate);
  const frameCount = Math.max(0, Math.round(source.duration * target.sampleRate));
  const ratio = source.sampleRate / target.sampleRate;
  for (let channel = 0; channel < target.numberOfChannels; channel += 1) {
    const output = target.getChannelData(channel);
    const sourceChannel = source.getChannelData(
      Math.min(channel, source.numberOfChannels - 1),
    );
    for (let frame = 0; frame < frameCount; frame += 1) {
      const dest = startFrame + frame;
      if (dest < 0 || dest >= output.length) continue;
      const position = frame * ratio;
      const left = Math.floor(position);
      const right = Math.min(sourceChannel.length - 1, left + 1);
      const fraction = position - left;
      const start = sourceChannel[left] ?? 0;
      const next = sourceChannel[right] ?? start;
      output[dest] = start + (next - start) * fraction;
    }
  }
}

async function encodeVideoSegment(params: {
  video: InputVideoTrack;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  canvasSource: CanvasSource;
  cursor: number;
}): Promise<{ duration: number; origin: number }> {
  const sink = new VideoSampleSink(params.video);
  let origin: number | null = null;
  let lastEnd = 0;
  let frames = 0;
  for await (const sample of sink.samples()) {
    try {
      if (origin == null) origin = sample.timestamp;
      const relative = Math.max(0, sample.timestamp - origin);
      const frameDuration = sample.duration > 0 ? sample.duration : 1 / 30;
      const timestamp = Math.max(relative, lastEnd);
      params.context.setTransform(1, 0, 0, 1, 0, 0);
      params.context.fillStyle = "#000000";
      params.context.fillRect(0, 0, params.canvas.width, params.canvas.height);
      sample.drawWithFit(params.context, { fit: "contain" });
      await params.canvasSource.add(
        params.cursor + timestamp,
        frameDuration,
        timestamp === 0 ? { keyFrame: true } : undefined,
      );
      lastEnd = timestamp + frameDuration;
      frames += 1;
    } finally {
      sample.close();
    }
  }
  if (frames === 0 || origin == null || !(lastEnd > 0)) unusable();
  return { duration: lastEnd, origin };
}

async function buildSegmentAudio(params: {
  audio: InputAudioTrack | null;
  duration: number;
  origin: number;
  sampleRate: number;
  channels: number;
}): Promise<AudioBuffer> {
  const length = Math.max(1, Math.round(params.duration * params.sampleRate));
  const buffer = new AudioBuffer({
    length,
    numberOfChannels: params.channels,
    sampleRate: params.sampleRate,
  });
  if (!params.audio) return buffer;
  const sink = new AudioSampleSink(params.audio);
  for await (const sample of sink.samples()) {
    try {
      mixSampleIntoBuffer(buffer, sample, params.origin);
    } finally {
      sample.close();
    }
  }
  return buffer;
}

/**
 * mediabunny Conversion 只接受一个 Input，不能把多段拼成一条。
 * 这里逐段解码，画面按第一段显示尺寸 contain 画进同一张画布，音轨时间戳接着上一段。
 */
async function joinTrimmedMp4s(parts: Blob[]): Promise<Blob> {
  if (!isVideoClipWebCodecsSupported()) {
    throw new Error(CLIP_TIMELINE_UNSUPPORTED_MESSAGE);
  }
  if (parts.length === 0) unusable();

  const opened: OpenedSegment[] = [];
  let output: Output | null = null;
  try {
    for (const part of parts) {
      opened.push(await openSegment(part));
    }

    const width = evenDimension(await opened[0].video.getDisplayWidth());
    const height = evenDimension(await opened[0].video.getDisplayHeight());
    if (!(width >= 2) || !(height >= 2)) unusable();

    const audioRef = opened.find((item) => item.audio)?.audio ?? null;
    const sampleRate = audioRef
      ? pickAudioSampleRate(await audioRef.getSampleRate())
      : 48000;
    const channels = audioRef
      ? Math.min(2, Math.max(1, await audioRef.getNumberOfChannels()))
      : 1;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) unusable();

    const target = new BufferTarget();
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });
    const canvasSource = new CanvasSource(canvas, {
      codec: "avc",
      bitrate: QUALITY_HIGH,
      latencyMode: "quality",
    });
    output.addVideoTrack(canvasSource);

    let audioSource: AudioBufferSource | null = null;
    if (audioRef) {
      audioSource = new AudioBufferSource({
        codec: "aac",
        bitrate: QUALITY_MEDIUM,
      });
      output.addAudioTrack(audioSource);
    }

    await output.start();

    let cursor = 0;
    for (const item of opened) {
      const encoded = await encodeVideoSegment({
        video: item.video,
        canvas,
        context,
        canvasSource,
        cursor,
      });
      if (audioSource) {
        const buffer = await buildSegmentAudio({
          audio: item.audio,
          duration: encoded.duration,
          origin: encoded.origin,
          sampleRate,
          channels,
        });
        await audioSource.add(buffer);
      }
      cursor += encoded.duration;
    }

    canvasSource.close();
    audioSource?.close();
    await output.finalize();
    if (!target.buffer) unusable();
    return new Blob([target.buffer], {
      type: output.format.mimeType || "video/mp4",
    });
  } catch (error) {
    if (output && output.state !== "finalized" && output.state !== "canceled") {
      try {
        await output.cancel();
      } catch {
        // 取消失败不影响原始错误
      }
    }
    if (error instanceof Error && error.message === CLIP_TIMELINE_UNSUPPORTED_MESSAGE) {
      throw error;
    }
    if (error instanceof Error && error.message === CLIP_TIMELINE_SOURCE_UNUSABLE_MESSAGE) {
      throw error;
    }
    throw new Error(CLIP_TIMELINE_SOURCE_UNUSABLE_MESSAGE, { cause: error });
  } finally {
    for (const item of opened) {
      try {
        item.input.dispose();
      } catch {
        // 释放失败不影响结果
      }
    }
  }
}

export async function concatClipTimeline(
  segments: ClipTimelineSegment[],
  deps?: ConcatClipTimelineDeps,
): Promise<Blob> {
  const download = deps?.download ?? downloadVideoClipSourceBlob;
  const trim = deps?.trim ?? trimVideoBlobWithMediabunny;
  const join = deps?.join ?? joinTrimmedMp4s;
  if (!deps?.join && !isVideoClipWebCodecsSupported()) {
    throw new Error(CLIP_TIMELINE_UNSUPPORTED_MESSAGE);
  }

  const parts: Blob[] = [];
  for (const segment of segments) {
    const source = await download(segment.sourceUrl);
    parts.push(await trim(source, segment.trimStart, segment.trimEnd));
  }
  return join(parts);
}
