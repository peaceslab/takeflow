import type { AudioAdjustParams } from "@canvas/lib/flow/audioAdjust";
import { clampAudioAdjustParams } from "@canvas/lib/flow/audioAdjust";

function copyChannelData(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let i = 0; i < buffer.numberOfChannels; i += 1) {
    channels.push(buffer.getChannelData(i).slice());
  }
  return channels;
}

function createBuffer(
  channels: Float32Array[],
  sampleRate: number,
): AudioBuffer {
  const length = channels[0]?.length ?? 0;
  const buffer = new AudioBuffer({
    length: Math.max(1, length),
    numberOfChannels: Math.max(1, channels.length),
    sampleRate,
  });
  channels.forEach((data, index) => {
    buffer.getChannelData(index).set(data);
  });
  return buffer;
}

function resampleChannel(input: Float32Array, nextLength: number): Float32Array {
  const output = new Float32Array(Math.max(1, nextLength));
  if (input.length === 0) return output;
  if (input.length === 1 || nextLength === 1) {
    output.fill(input[0] ?? 0);
    return output;
  }
  const scale = (input.length - 1) / (nextLength - 1);
  for (let i = 0; i < nextLength; i += 1) {
    const src = i * scale;
    const left = Math.floor(src);
    const right = Math.min(input.length - 1, left + 1);
    const frac = src - left;
    output[i] = input[left] * (1 - frac) + input[right] * frac;
  }
  return output;
}

function resampleBuffer(buffer: AudioBuffer, nextLength: number): AudioBuffer {
  const channels = copyChannelData(buffer).map((channel) =>
    resampleChannel(channel, nextLength),
  );
  return createBuffer(channels, buffer.sampleRate);
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextCtor) {
    throw new Error("AUDIO_DECODE_FAILED");
  }
  const context = new AudioContextCtor();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    return await context.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    throw new Error("AUDIO_DECODE_FAILED");
  } finally {
    await context.close().catch(() => undefined);
  }
}

export function extractWaveformPeaks(
  buffer: AudioBuffer,
  buckets: number,
): Float32Array {
  const count = Math.max(1, Math.round(buckets));
  const peaks = new Float32Array(count);
  const channelCount = Math.max(1, buffer.numberOfChannels);
  const samplesPerBucket = Math.max(1, Math.floor(buffer.length / count));
  for (let i = 0; i < count; i += 1) {
    const start = i * samplesPerBucket;
    const end = Math.min(buffer.length, start + samplesPerBucket);
    let peak = 0;
    for (let channel = 0; channel < channelCount; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let sample = start; sample < end; sample += 1) {
        const value = Math.abs(data[sample] ?? 0);
        if (value > peak) peak = value;
      }
    }
    peaks[i] = peak;
  }
  return peaks;
}

export function trimAudioBuffer(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
): AudioBuffer {
  const start = Math.max(0, Math.floor(startSec * buffer.sampleRate));
  const end = Math.min(
    buffer.length,
    Math.max(start + 1, Math.ceil(endSec * buffer.sampleRate)),
  );
  const length = Math.max(1, end - start);
  const channels: Float32Array[] = [];
  for (let i = 0; i < buffer.numberOfChannels; i += 1) {
    channels.push(buffer.getChannelData(i).slice(start, start + length));
  }
  return createBuffer(channels, buffer.sampleRate);
}

function applyGainAndFades(
  buffer: AudioBuffer,
  volume: number,
  fadeInSec: number,
  fadeOutSec: number,
): AudioBuffer {
  const channels = copyChannelData(buffer);
  const fadeInSamples = Math.min(
    buffer.length,
    Math.max(0, Math.round(fadeInSec * buffer.sampleRate)),
  );
  const fadeOutSamples = Math.min(
    buffer.length,
    Math.max(0, Math.round(fadeOutSec * buffer.sampleRate)),
  );
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      let gain = volume;
      if (fadeInSamples > 0 && i < fadeInSamples) {
        gain *= i / fadeInSamples;
      }
      if (fadeOutSamples > 0 && i >= channel.length - fadeOutSamples) {
        const remain = channel.length - 1 - i;
        gain *= Math.max(0, remain / fadeOutSamples);
      }
      channel[i] *= gain;
    }
  }
  return createBuffer(channels, buffer.sampleRate);
}

export function applyAudioAdjustments(
  buffer: AudioBuffer,
  rawParams: AudioAdjustParams,
): AudioBuffer {
  const params = clampAudioAdjustParams(rawParams, buffer.duration);
  let next = buffer;

  if (Math.abs(params.pitch) >= 1e-3) {
    const pitchRatio = 2 ** (params.pitch / 12);
    const pitchedLength = Math.max(1, Math.round(next.length / pitchRatio));
    next = resampleBuffer(next, pitchedLength);
    next = resampleBuffer(next, buffer.length);
  }

  if (Math.abs(params.speed - 1) >= 1e-3) {
    const spedLength = Math.max(1, Math.round(next.length / params.speed));
    next = resampleBuffer(next, spedLength);
  }

  return applyGainAndFades(next, params.volume, params.fadeIn, params.fadeOut);
}

export function encodeWav(buffer: AudioBuffer): Blob {
  const channelCount = Math.max(1, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const sampleCount = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const dataSize = sampleCount * blockAlign;
  const headerSize = 44;
  const arrayBuffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  const channels = copyChannelData(buffer);
  let offset = 44;
  for (let i = 0; i < sampleCount; i += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel]?.[i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

export async function clipAudioBlob(
  blob: Blob,
  start: number,
  end: number,
): Promise<{ blob: Blob; duration: number }> {
  const decoded = await decodeAudioBlob(blob);
  const trimmed = trimAudioBuffer(decoded, start, end);
  return { blob: encodeWav(trimmed), duration: trimmed.duration };
}

export async function adjustAudioBlob(
  blob: Blob,
  params: AudioAdjustParams,
): Promise<{ blob: Blob; duration: number }> {
  const decoded = await decodeAudioBlob(blob);
  const adjusted = applyAudioAdjustments(decoded, params);
  return { blob: encodeWav(adjusted), duration: adjusted.duration };
}
