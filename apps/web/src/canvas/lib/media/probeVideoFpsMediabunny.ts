import { ALL_FORMATS, Input, UrlSource } from "mediabunny";

/**
 * 可注入的 mediabunny Input 工厂，便于单测用 fake 替换真实 UrlSource。
 */
export type VideoFpsInputFactory = (url: string) => {
  getPrimaryVideoTrack(): Promise<{
    computePacketStats(): Promise<{ averagePacketRate?: number }>;
    displayWidth?: number;
    displayHeight?: number;
    codedWidth?: number;
    codedHeight?: number;
  } | null>;
  dispose(): void;
};

export type VideoProbeMetadata = {
  fps: number | null;
  width: number | null;
  height: number | null;
};

export type ProbeVideoFpsOptions = {
  createInput?: VideoFpsInputFactory;
  /** 缓存键；签名 URL 探测时传原始 OSS URL */
  cacheKey?: string;
  timeoutMs?: number;
};

const defaultCreateInput: VideoFpsInputFactory = (url) =>
  new Input({ formats: ALL_FORMATS, source: new UrlSource(url) });

function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** 按源 URL 缓存 fps，避免选中节点时重复探测。失败不写缓存，便于重试。 */
const videoFpsByUrl = new Map<string, number>();
const videoFpsInflight = new Map<string, Promise<number | null>>();

export function peekVideoFpsCache(url: string): number | null {
  const cached = videoFpsByUrl.get(url);
  return cached === undefined ? null : cached;
}

function resolveProbeArgs(
  url: string,
  createInputOrOptions: VideoFpsInputFactory | ProbeVideoFpsOptions,
): { createInput: VideoFpsInputFactory; cacheKey: string; timeoutMs: number } {
  if (typeof createInputOrOptions === "function") {
    return { createInput: createInputOrOptions, cacheKey: url, timeoutMs: 15_000 };
  }
  return {
    createInput: createInputOrOptions.createInput ?? defaultCreateInput,
    cacheKey: createInputOrOptions.cacheKey ?? url,
    timeoutMs: createInputOrOptions.timeoutMs ?? 15_000,
  };
}

/**
 * 只读容器头估算主视频轨平均包率（fps）。
 * 缓存请用原始 OSS URL 作 key（签名 URL 会过期，不能当 cache key）。
 * flv/avi/wmv 等不支持容器抛错时返回 null。
 */
export async function probeVideoUrlFps(
  url: string,
  createInputOrOptions: VideoFpsInputFactory | ProbeVideoFpsOptions = defaultCreateInput,
): Promise<number | null> {
  const { createInput, cacheKey, timeoutMs } = resolveProbeArgs(url, createInputOrOptions);

  const cached = videoFpsByUrl.get(cacheKey);
  if (cached !== undefined) return cached;

  const inflight = videoFpsInflight.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async (): Promise<number | null> => {
    let input: ReturnType<VideoFpsInputFactory> | undefined;
    try {
      const created = createInput(url);
      input = created;
      const fps = await raceWithTimeout(
        (async () => {
          const track = await created.getPrimaryVideoTrack();
          if (!track) return null;
          const stats = await track.computePacketStats();
          const value = Number(stats?.averagePacketRate);
          if (!Number.isFinite(value) || value <= 0) return null;
          videoFpsByUrl.set(cacheKey, value);
          return value;
        })(),
        timeoutMs,
      );
      return fps;
    } catch {
      return null;
    } finally {
      input?.dispose();
    }
  })();

  videoFpsInflight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    videoFpsInflight.delete(cacheKey);
  }
}

const EMPTY_METADATA: VideoProbeMetadata = { fps: null, width: null, height: null };

function parsePositiveNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function resolveDimension(display: unknown, coded: unknown): number | null {
  return parsePositiveNumber(display) ?? parsePositiveNumber(coded);
}

/**
 * 同一次 Input 读主视频轨 averagePacketRate + 宽高。
 * 成功的 fps 写入现有 videoFpsByUrl 缓存；失败不写缓存。
 * 宽高优先 displayWidth/Height，否则 codedWidth/Height。
 */
export async function probeVideoUrlMetadata(
  url: string,
  createInputOrOptions: VideoFpsInputFactory | ProbeVideoFpsOptions = defaultCreateInput,
): Promise<VideoProbeMetadata> {
  const { createInput, cacheKey, timeoutMs } = resolveProbeArgs(url, createInputOrOptions);

  let input: ReturnType<VideoFpsInputFactory> | undefined;
  try {
    const created = createInput(url);
    input = created;
    const result = await raceWithTimeout(
      (async (): Promise<VideoProbeMetadata> => {
        const track = await created.getPrimaryVideoTrack();
        if (!track) return EMPTY_METADATA;
        const stats = await track.computePacketStats();
        const fps = parsePositiveNumber(stats?.averagePacketRate);
        if (fps !== null) {
          videoFpsByUrl.set(cacheKey, fps);
        }
        return {
          fps,
          width: resolveDimension(track.displayWidth, track.codedWidth),
          height: resolveDimension(track.displayHeight, track.codedHeight),
        };
      })(),
      timeoutMs,
    );
    return result ?? EMPTY_METADATA;
  } catch {
    return EMPTY_METADATA;
  } finally {
    input?.dispose();
  }
}
