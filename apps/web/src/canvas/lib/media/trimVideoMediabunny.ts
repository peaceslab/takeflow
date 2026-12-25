import { downloadFile, getOssAccessibleUrl } from "@canvas/lib/api/oss";
import {
  assertConversionKeepsTrack,
  type ConversionTrackSummary,
} from "@canvas/lib/media/avSeparateMediabunny";
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
} from "mediabunny";

type TrimConversion = ConversionTrackSummary & {
  onProgress?: (pct: number) => void;
  execute: () => Promise<void>;
};

type TrimOutputResult = {
  target: { buffer?: ArrayBuffer };
  format: { mimeType: string };
};

export type TrimVideoMediabunnyDeps = {
  initConversion: (opts: {
    input: Input;
    output: Output;
    trim: { start: number; end: number };
  }) => Promise<TrimConversion>;
  createOutput: () => TrimOutputResult;
};

async function fetchBlobDirect(url: string): Promise<Blob> {
  const response = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!response.ok) {
    throw new Error(`VIDEO_CLIP_DOWNLOAD_HTTP_${response.status}`);
  }
  return response.blob();
}

/**
 * 取源视频字节：优先签名 URL 直连（省一次后端中转），失败（签名接口异常 / CORS /
 * 断网 / 非 2xx）时回退到仓库既有的 `/oss/download` 代理。两条路都失败才算失败。
 */
export async function downloadVideoClipSourceBlob(url: string): Promise<Blob> {
  let accessibleUrl = url;
  try {
    accessibleUrl = (await getOssAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }

  try {
    return await fetchBlobDirect(accessibleUrl);
  } catch {
    // 跨域被拒 / 网络异常 / 非 2xx：回退后端下载代理
  }

  return downloadFile(url);
}

export async function trimVideoBlobWithMediabunny(
  input: Blob,
  start: number,
  end: number,
  deps?: TrimVideoMediabunnyDeps,
): Promise<Blob> {
  const trim = { start, end };

  if (deps?.initConversion && deps?.createOutput) {
    const outputResult = deps.createOutput();
    const conversion = await deps.initConversion({
      input: null as unknown as Input,
      output: null as unknown as Output,
      trim,
    });
    assertConversionKeepsTrack(conversion, "video");
    await conversion.execute();
    if (!outputResult.target.buffer) {
      throw new Error("Trim video export produced no output buffer");
    }
    return new Blob([outputResult.target.buffer], {
      type: outputResult.format.mimeType,
    });
  }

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
      trim,
      showWarnings: false,
    });
    assertConversionKeepsTrack(conversion, "video");
    await conversion.execute();
    if (!target.buffer) {
      throw new Error("Trim video export produced no output buffer");
    }
    return new Blob([target.buffer], { type: output.format.mimeType });
  } finally {
    source.dispose();
  }
}
