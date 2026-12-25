export const EXPAND_ASPECT_PRESETS = [
  "original",
  "1:1",
  "4:3",
  "3:4",
  "16:9",
  "9:16",
  "21:9",
] as const;

export type ExpandAspectPreset = (typeof EXPAND_ASPECT_PRESETS)[number];

/** Pro API 支持的比例（用于 original 映射） */
export const PROVIDER_EXPAND_ASPECTS = [
  "1:1",
  "4:3",
  "3:4",
  "16:9",
  "9:16",
  "21:9",
  "2:3",
  "3:2",
  "4:5",
  "5:4",
] as const;

export type ExpandFrameRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

function parseRatio(value: string): number {
  const [w, h] = value.split(":").map(Number);
  return w / h;
}

export function mapExpandAspectToProvider(
  preset: ExpandAspectPreset,
  imageWidth: number,
  imageHeight: number,
): string {
  if (preset !== "original") return preset;
  const target = imageWidth / Math.max(1, imageHeight);
  let best: string = "1:1";
  let bestDiff = Infinity;
  for (const a of PROVIDER_EXPAND_ASPECTS) {
    const diff = Math.abs(parseRatio(a) - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = a;
    }
  }
  return best;
}

/** 保证外框完整覆盖原图且不小于原图 */
export function clampExpandFrame(
  frame: ExpandFrameRect,
  imageWidth: number,
  imageHeight: number,
): ExpandFrameRect {
  let { x, y, width, height } = frame;
  width = Math.max(width, imageWidth);
  height = Math.max(height, imageHeight);
  // 原图必须完全落在外框内
  x = Math.min(x, 0);
  y = Math.min(y, 0);
  if (x + width < imageWidth) width = imageWidth - x;
  if (y + height < imageHeight) height = imageHeight - y;
  return { x, y, width, height };
}

/**
 * clamp 后若比例被破坏，向外扩一边以恢复 ratio，并继续保证覆盖原图。
 * 只外扩、不缩小。
 */
export function clampExpandFrameKeepingAspect(
  frame: ExpandFrameRect,
  imageWidth: number,
  imageHeight: number,
  ratio: number,
): ExpandFrameRect {
  if (!(ratio > 0) || !Number.isFinite(ratio)) {
    return clampExpandFrame(frame, imageWidth, imageHeight);
  }

  let result = clampExpandFrame(frame, imageWidth, imageHeight);
  for (let i = 0; i < 4; i++) {
    const current = result.width / Math.max(1e-9, result.height);
    if (Math.abs(current - ratio) < 1e-6) break;
    if (current < ratio) {
      const nextWidth = result.height * ratio;
      const grow = nextWidth - result.width;
      result = {
        x: result.x - grow / 2,
        y: result.y,
        width: nextWidth,
        height: result.height,
      };
    } else {
      const nextHeight = result.width / ratio;
      const grow = nextHeight - result.height;
      result = {
        x: result.x,
        y: result.y - grow / 2,
        width: result.width,
        height: nextHeight,
      };
    }
    result = clampExpandFrame(result, imageWidth, imageHeight);
  }
  return result;
}

/** 左上 floor、右下 ceil，保证整数像素且不裁切 */
export function integerizeExpandFrame(frame: ExpandFrameRect): ExpandFrameRect {
  const left = Math.floor(frame.x);
  const top = Math.floor(frame.y);
  const right = Math.ceil(frame.x + frame.width);
  const bottom = Math.ceil(frame.y + frame.height);
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

/** 合成前：clamp → 整数化 → 再 clamp，canvas 尺寸与 drawImage 偏移一致 */
export function normalizeExpandFrameForCompose(
  frame: ExpandFrameRect,
  imageWidth: number,
  imageHeight: number,
): ExpandFrameRect {
  const clamped = clampExpandFrame(frame, imageWidth, imageHeight);
  const intFrame = integerizeExpandFrame(clamped);
  return clampExpandFrame(intFrame, imageWidth, imageHeight);
}

export function frameForAspectPreset(
  preset: ExpandAspectPreset,
  imageWidth: number,
  imageHeight: number,
  scale = 1.2,
): ExpandFrameRect {
  const ratio =
    preset === "original" ? imageWidth / imageHeight : parseRatio(preset);
  // 以原图为中心，外扩到目标比例，且至少覆盖原图
  let width = imageWidth * scale;
  let height = width / ratio;
  if (height < imageHeight * scale) {
    height = imageHeight * scale;
    width = height * ratio;
  }
  if (width < imageWidth) {
    width = imageWidth;
    height = width / ratio;
  }
  if (height < imageHeight) {
    height = imageHeight;
    width = height * ratio;
  }
  const x = (imageWidth - width) / 2;
  const y = (imageHeight - height) / 2;
  return clampExpandFrame({ x, y, width, height }, imageWidth, imageHeight);
}

function resolveImageSize(
  image: CanvasImageSource & { width: number; height: number },
): { width: number; height: number } {
  const withNatural = image as {
    width: number;
    height: number;
    naturalWidth?: number;
    naturalHeight?: number;
  };
  const width =
    typeof withNatural.naturalWidth === "number" && withNatural.naturalWidth > 0
      ? withNatural.naturalWidth
      : withNatural.width;
  const height =
    typeof withNatural.naturalHeight === "number" &&
    withNatural.naturalHeight > 0
      ? withNatural.naturalHeight
      : withNatural.height;
  return { width, height };
}

export async function composeExpandCanvas(params: {
  image: CanvasImageSource & { width: number; height: number };
  frame: ExpandFrameRect;
}): Promise<Blob> {
  const { image, frame } = params;
  const { width: imageWidth, height: imageHeight } = resolveImageSize(image);
  const safeFrame = normalizeExpandFrameForCompose(
    frame,
    imageWidth,
    imageHeight,
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, safeFrame.width);
  canvas.height = Math.max(1, safeFrame.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // 原图绘制在相对外框的 (-frame.x, -frame.y)
  ctx.drawImage(image, -safeFrame.x, -safeFrame.y);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("合成失败"))),
      "image/png",
    );
  });
}
