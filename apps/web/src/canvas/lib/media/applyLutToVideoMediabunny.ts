import type { ColorGradeRenderParams } from "@canvas/lib/flow/colorGrade";
import { resolveColorLutVideoLimitError } from "@canvas/lib/flow/colorLut";
import { isVideoClipWebCodecsSupported } from "@canvas/lib/flow/videoClip";
import { createLutRenderer, isWebGL2Supported, type LutRenderer } from "@canvas/lib/lut/lutRenderer";
import type { CubeLut } from "@canvas/lib/lut/parseCube";
import { assertConversionKeepsTrack } from "@canvas/lib/media/avSeparateMediabunny";
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  canEncodeAudio,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  VideoSample,
} from "mediabunny";

export function isColorLutVideoSupported(): boolean {
  return isVideoClipWebCodecsSupported() && isWebGL2Supported();
}

/**
 * 逐帧过 LUT 着色器后按原分辨率 / 帧率重编码为 H.264 MP4。
 * 音轨能直接拷贝时原样保留；带编辑列表偏移等必须重编码时仍输出 AAC
 * （Chromium 的 AAC 编码器不支持 32kHz 等采样率，Conversion 会自动重采样到 48kHz），
 * 不锁定的话 Conversion 会退到 Opus，剪辑软件常读不出声音。
 */
export async function applyLutToVideoBlob(params: {
  input: Blob;
  lut: CubeLut;
  grade: ColorGradeRenderParams;
  onProgress?: (progress: number) => void;
}): Promise<{ blob: Blob; width?: number; height?: number }> {
  if (!isVideoClipWebCodecsSupported()) {
    throw new Error("COLOR_LUT_WEBCODECS_UNSUPPORTED");
  }
  const source = new Input({ formats: ALL_FORMATS, source: new BlobSource(params.input) });
  let renderer: LutRenderer | null = null;
  try {
    // 节点侧的时长 / 尺寸可能还没加载出来，这里按真实元数据兜底。
    const videoTrack = await source.getPrimaryVideoTrack();
    const width = videoTrack ? await videoTrack.getDisplayWidth() : undefined;
    const height = videoTrack ? await videoTrack.getDisplayHeight() : undefined;
    const limit = resolveColorLutVideoLimitError({
      duration: await source.computeDuration(),
      width,
      height,
    });
    if (limit === "duration") throw new Error("COLOR_LUT_VIDEO_TOO_LONG");
    if (limit === "resolution") throw new Error("COLOR_LUT_VIDEO_TOO_LARGE");

    const lutRenderer = createLutRenderer();
    renderer = lutRenderer;
    lutRenderer.setLut(params.lut);
    let firstFrameChecked = false;
    const target = new BufferTarget();
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });
    const conversion = await Conversion.init({
      input: source,
      output,
      showWarnings: false,
      video: {
        codec: "avc",
        forceTranscode: true,
        // process 拿到的是未旋转的解码帧，编码前才按返回 sample 的 rotation 旋转，
        // 所以按旋转前尺寸渲染并带上 rotation。必须保持同步：VideoSample 构造时立即把
        // canvas 拷成 VideoFrame，下一帧才会覆盖同一块 canvas。
        process: (sample) => {
          const width = sample.squarePixelWidth;
          const height = sample.squarePixelHeight;
          lutRenderer.render(sample.toCanvasImageSource(), width, height, params.grade);
          if (!firstFrameChecked) {
            lutRenderer.assertRendered(width, height);
            firstFrameChecked = true;
          }
          return new VideoSample(lutRenderer.canvas, {
            timestamp: sample.timestamp,
            duration: sample.duration,
            rotation: sample.rotation,
          });
        },
      },
      // 浏览器编不了 AAC 时不能锁定编码，否则需要重编码的音轨会被直接丢弃。
      audio: (await canEncodeAudio("aac")) ? { codec: "aac" } : undefined,
    });
    assertConversionKeepsTrack(conversion, "video");
    if (params.onProgress) conversion.onProgress = params.onProgress;
    await conversion.execute();
    if (!target.buffer) {
      throw new Error("COLOR_LUT_VIDEO_EMPTY_OUTPUT");
    }
    return { blob: new Blob([target.buffer], { type: output.format.mimeType }), width, height };
  } finally {
    renderer?.dispose();
    source.dispose();
  }
}
