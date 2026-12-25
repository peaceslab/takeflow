import { getImageProxyUrl } from "@canvas/lib/api/oss";
import type { ColorGradeRenderParams } from "@canvas/lib/flow/colorGrade";
import type { ColorLutImageExportFormat } from "@canvas/lib/flow/colorLut";
import { createLutRenderer } from "./lutRenderer";
import type { CubeLut } from "./parseCube";

export function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("COLOR_LUT_IMAGE_LOAD_FAILED"));
    image.src = getImageProxyUrl(url);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, format: ColorLutImageExportFormat): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("COLOR_LUT_EXPORT_FAILED"))),
      format.mimeType,
      format.quality,
    );
  });
}

export async function applyLutToImageUrl(params: {
  url: string;
  lut: CubeLut;
  grade: ColorGradeRenderParams;
  format: ColorLutImageExportFormat;
}): Promise<{ blob: Blob; width: number; height: number }> {
  const image = await loadCorsImage(params.url);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const renderer = createLutRenderer();
  try {
    renderer.setLut(params.lut);
    renderer.render(image, width, height, params.grade);
    renderer.assertRendered(width, height);
    const blob = await canvasToBlob(renderer.canvas, params.format);
    return { blob, width, height };
  } finally {
    renderer.dispose();
  }
}
