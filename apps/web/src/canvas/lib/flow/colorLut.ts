import type { createAsset } from "@canvas/lib/api/assets";
import type { ColorLutCategoryOption, ColorLutPreset } from "@canvas/lib/api/colorLuts";
import { isServerApiError } from "@canvas/lib/api/fetch";
import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import {
  normalizeColorGradeParams,
  type ColorGradeParams,
  type ColorGradeSource,
} from "@canvas/lib/flow/colorGrade";
import { CubeParseError } from "@canvas/lib/lut/parseCube";

export const COLOR_LUT_VIDEO_MAX_DURATION_SEC = 60;
export const COLOR_LUT_VIDEO_MAX_LONG_EDGE = 3840;
export const COLOR_LUT_PREVIEW_MAX_LONG_EDGE = 1920;
/** 播放中按屏幕尺寸画，长边再封顶，避免每帧上传整段原片。 */
export const COLOR_LUT_PLAYBACK_MAX_LONG_EDGE = 1280;
export const COLOR_LUT_INLINE_PRESET_COUNT = 10;
export const COLOR_LUT_DEFAULT_INTENSITY = 1;

export type ColorLutMediaKind = "image" | "video";

export const COLOR_LUT_RESULT_NODE_TYPE = {
  image: "processedImageNode",
  video: "processedVideoNode",
} as const;

export function clampColorLutIntensity(value: number): number {
  if (!Number.isFinite(value)) return COLOR_LUT_DEFAULT_INTENSITY;
  return Math.min(Math.max(value, 0), 1);
}

export function createColorLutResultNodeData(name: string, colorGradeParams: ColorGradeParams) {
  return { name, status: "pending" as const, colorGradeParams };
}

export type ColorGradeReEditParams = ColorGradeParams & { source: ColorGradeSource };

/** 只有完成且记录了原始素材的调色结果能再次编辑；第一、二期的结果没有 source。 */
export function resolveColorGradeReEdit(data: {
  status?: unknown;
  colorGradeParams?: unknown;
}): ColorGradeReEditParams | null {
  if (data.status !== "completed") return null;
  const params = normalizeColorGradeParams(data.colorGradeParams);
  if (!params?.source) return null;
  return params as ColorGradeReEditParams;
}

export function resolveReEditPreset(
  lutId: string | null | undefined,
  presets: readonly { id: string }[],
): { presetId: string | null; presetRemoved: boolean } {
  if (!lutId) return { presetId: null, presetRemoved: false };
  if (presets.some((preset) => preset.id === lutId)) return { presetId: lutId, presetRemoved: false };
  return { presetId: null, presetRemoved: true };
}

export function formatColorGradeNodeName(
  params: { lutName?: string; intensity: number; hasAdjustments: boolean },
  t?: CanvasToolsT,
): string {
  const { lutName } = params;
  if (!lutName) return canvasText(t, "names.colorGrade", "调色结果");
  const percent = Math.round(clampColorLutIntensity(params.intensity) * 100);
  if (params.hasAdjustments) {
    return canvasText(t, "names.colorLutAdjusted", `调色结果（${lutName} ${percent}% + 调整）`, {
      name: lutName,
      percent,
    });
  }
  return canvasText(t, "names.colorLut", `调色结果（${lutName} ${percent}%）`, {
    name: lutName,
    percent,
  });
}

/** 刷新后仍 pending 且本会话没有调色锁时视为中断。锁必须在结果节点挂载前 begin。 */
export function isColorLutStalePending(
  data: { status?: unknown; result?: unknown; task_id?: unknown; colorGradeParams?: unknown },
  inFlight: boolean,
): boolean {
  if (inFlight) return false;
  if (data.result) return false;
  if (typeof data.task_id === "string" && data.task_id.length > 0) return false;
  if (!data.colorGradeParams || typeof data.colorGradeParams !== "object") return false;
  return data.status === "pending" || data.status === "processing";
}

export function staleColorLutPendingError(t?: CanvasToolsT): string {
  return canvasText(t, "colorLut.stalePending", "调色未完成，请重试");
}

export function resolveColorLutVideoLimitError(meta: {
  duration?: number;
  width?: number;
  height?: number;
}): "duration" | "resolution" | null {
  if (typeof meta.duration === "number" && meta.duration > COLOR_LUT_VIDEO_MAX_DURATION_SEC) {
    return "duration";
  }
  const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
  if (longEdge > COLOR_LUT_VIDEO_MAX_LONG_EDGE) return "resolution";
  return null;
}

export interface ColorLutImageExportFormat {
  mimeType: "image/png" | "image/jpeg";
  extension: "png" | "jpg";
  quality?: number;
}

export function resolveColorLutImageExportFormat(sourceUrl: string): ColorLutImageExportFormat {
  let pathname = sourceUrl;
  try {
    pathname = new URL(sourceUrl, "https://local.invalid").pathname;
  } catch {
    pathname = sourceUrl.split("?")[0];
  }
  const lower = pathname.toLowerCase();
  // webp 可能带透明通道，导成 JPEG 会把透明区域压成黑色。
  if (lower.endsWith(".png") || lower.endsWith(".webp")) {
    return { mimeType: "image/png", extension: "png" };
  }
  return { mimeType: "image/jpeg", extension: "jpg", quality: 0.95 };
}

export function resolveColorLutRenderSize(
  width: number,
  height: number,
  maxLongEdge: number,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width) || 1);
  const h = Math.max(1, Math.round(height) || 1);
  const scale = Math.min(1, maxLongEdge / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** 播放时用元素在屏幕上的尺寸（最多 2 倍屏）当作画布长边，暂停时调用方仍可用预览上限。 */
export function resolveDisplayedLongEdge(
  element: HTMLElement | null,
  sourceLongEdge: number,
  cap: number,
): number {
  const css = element ? Math.max(element.clientWidth, element.clientHeight) : 0;
  const pixels = Math.ceil(css * Math.min(window.devicePixelRatio || 1, 2));
  const target = pixels > 0 ? pixels : Math.min(cap, sourceLongEdge);
  return Math.min(cap, Math.max(1, sourceLongEdge), Math.max(1, target));
}

export function buildColorLutAssetPayload(input: {
  kind: ColorLutMediaKind;
  fileName: string;
  publicUrl: string;
  fileSize: number;
  projectId?: string;
  inputAssetId?: string;
  width?: number;
  height?: number;
  duration?: number;
}): Parameters<typeof createAsset>[0] {
  return {
    file_name: input.fileName,
    oss_url: input.publicUrl,
    file_size: input.fileSize,
    file_type: input.kind,
    source_node_type: COLOR_LUT_RESULT_NODE_TYPE[input.kind],
    ...(input.projectId && input.projectId !== "new" ? { project_id: input.projectId } : {}),
    ...(input.inputAssetId ? { input_asset_ids: [input.inputAssetId] } : {}),
    ...(typeof input.width === "number" ? { width: input.width } : {}),
    ...(typeof input.height === "number" ? { height: input.height } : {}),
    ...(typeof input.duration === "number" ? { duration: input.duration } : {}),
  };
}

export function resolveColorLutName(
  preset: Pick<ColorLutPreset, "name" | "nameEn">,
  locale: string,
): string {
  const english = preset.nameEn?.trim();
  return locale === "en" && english ? english : preset.name;
}

export function resolveColorLutCategoryName(
  category: Pick<ColorLutCategoryOption, "name" | "nameEn">,
  locale: string,
): string {
  const english = category.nameEn?.trim();
  return locale === "en" && english ? english : category.name;
}

export function buildInlineColorLutPresets(
  presets: ColorLutPreset[],
  pinnedId: string | null,
  count: number,
): ColorLutPreset[] {
  const head = presets.slice(0, count);
  if (!pinnedId || head.some((p) => p.id === pinnedId)) return head;
  const pinned = presets.find((p) => p.id === pinnedId);
  if (!pinned) return head;
  return [pinned, ...head.slice(0, count - 1)];
}

export function filterColorLutPresets(
  presets: ColorLutPreset[],
  filter: { categoryId: string | "all"; keyword: string },
): ColorLutPreset[] {
  const keyword = filter.keyword.trim().toLowerCase();
  return presets.filter((p) => {
    if (filter.categoryId !== "all" && p.categoryId !== filter.categoryId) return false;
    if (!keyword) return true;
    return [p.name, p.nameEn ?? ""].some((name) => name.toLowerCase().includes(keyword));
  });
}

export function resolveColorLutErrorMessage(error: unknown, t?: CanvasToolsT): string {
  if (error instanceof CubeParseError) {
    return canvasText(t, "colorLut.lutLoadFailed", "调色预设加载失败，请重试");
  }
  const message = error instanceof Error ? error.message : "";
  if (message === "COLOR_LUT_WEBGL2_UNSUPPORTED") {
    return canvasText(t, "colorLut.webglUnsupported", "当前浏览器不支持调色");
  }
  if (message === "COLOR_LUT_WEBCODECS_UNSUPPORTED" || message.startsWith("SILENT_VIDEO_")) {
    return canvasText(t, "colorLut.videoUnsupported", "当前浏览器不支持视频调色");
  }
  if (message.startsWith("COLOR_LUT_DOWNLOAD_HTTP_")) {
    return canvasText(t, "colorLut.lutLoadFailed", "调色预设加载失败，请重试");
  }
  if (message === "COLOR_LUT_VIDEO_TOO_LONG") {
    return canvasText(t, "colorLut.videoTooLong", "视频超过 60 秒，暂不支持调色");
  }
  if (message === "COLOR_LUT_VIDEO_TOO_LARGE") {
    return canvasText(t, "colorLut.videoTooLarge", "视频分辨率超过 4K，暂不支持调色");
  }
  if (message === "COLOR_LUT_IMAGE_TOO_LARGE") {
    return canvasText(t, "colorLut.imageTooLarge", "图片尺寸超出浏览器处理上限，暂不支持调色");
  }
  if (message === "COLOR_LUT_BUSY") {
    return canvasText(t, "colorLut.busy", "正在调色，请稍候");
  }
  // 只有 $fetch 生成的接口错误是给用户看的文案；解码 / WebGL / 原生 fetch 报错一律兜底。
  if (isServerApiError(error) && message) return message;
  return canvasText(t, "colorLut.failed", "调色失败，请重试");
}
