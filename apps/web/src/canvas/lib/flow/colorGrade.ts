import { sampleLut, type Rgb } from "@canvas/lib/lut/sampleLut";
import type { CubeLut } from "@canvas/lib/lut/parseCube";
import {
  applyCurvesToRgb,
  buildCurveTable,
  hasColorCurves,
  normalizeColorCurves,
  type ColorCurves,
} from "./colorCurves";
import {
  applyHslToRgb,
  hasColorHslAdjustments,
  normalizeColorHsl,
  type ColorHsl,
} from "./colorHsl";
import {
  applyWheelsToRgb,
  buildWheelUniforms,
  hasColorWheels,
  normalizeColorWheels,
  type ColorWheels,
  type WheelUniforms,
} from "./colorWheels";
import { clamp01, linearToSrgb, srgbToLinear } from "./colorMath";

export type ColorGradeAdjustmentKey = "exposure" | "temperature" | "contrast" | "saturation";

export interface ColorGradeAdjustments {
  exposure: number;
  temperature: number;
  contrast: number;
  saturation: number;
}

export interface ColorGradeSource {
  url: string;
  assetId?: string;
  duration?: number;
}

/** 结果节点 data.colorGradeParams；第三期后续批次在此并列新增可选字段。 */
export interface ColorGradeParams {
  lut?: { id: string; name: string };
  intensity: number;
  adjustments: ColorGradeAdjustments;
  wheels?: ColorWheels;
  curves?: ColorCurves;
  hsl?: ColorHsl;
  source?: ColorGradeSource;
}

export interface ColorGradeRenderParams {
  intensity: number;
  adjustments: ColorGradeAdjustments;
  wheels?: ColorWheels;
  curves?: ColorCurves;
  hsl?: ColorHsl;
}

export const COLOR_GRADE_ADJUSTMENT_KEYS = [
  "exposure",
  "temperature",
  "contrast",
  "saturation",
] as const satisfies readonly ColorGradeAdjustmentKey[];

export const COLOR_GRADE_ADJUSTMENT_RANGES: Record<
  ColorGradeAdjustmentKey,
  { min: number; max: number; step: number }
> = {
  exposure: { min: -2, max: 2, step: 0.1 },
  temperature: { min: -100, max: 100, step: 1 },
  contrast: { min: -100, max: 100, step: 1 },
  saturation: { min: -100, max: 100, step: 1 },
};

export const DEFAULT_COLOR_GRADE_ADJUSTMENTS: ColorGradeAdjustments = Object.freeze({
  exposure: 0,
  temperature: 0,
  contrast: 0,
  saturation: 0,
});

export function clampColorGradeAdjustment(key: ColorGradeAdjustmentKey, value: number): number {
  if (!Number.isFinite(value)) return 0;
  const { min, max, step } = COLOR_GRADE_ADJUSTMENT_RANGES[key];
  const clamped = Math.min(Math.max(value, min), max);
  const decimals = step < 1 ? 1 : 0;
  const rounded = Number((Math.round(clamped / step) * step).toFixed(decimals));
  return rounded === 0 ? 0 : rounded;
}

export function clampColorGradeAdjustments(
  input?: Partial<ColorGradeAdjustments>,
): ColorGradeAdjustments {
  return {
    exposure: clampColorGradeAdjustment("exposure", input?.exposure ?? 0),
    temperature: clampColorGradeAdjustment("temperature", input?.temperature ?? 0),
    contrast: clampColorGradeAdjustment("contrast", input?.contrast ?? 0),
    saturation: clampColorGradeAdjustment("saturation", input?.saturation ?? 0),
  };
}

export function hasColorGradeAdjustments(adjustments: ColorGradeAdjustments): boolean {
  return COLOR_GRADE_ADJUSTMENT_KEYS.some((key) => adjustments[key] !== 0);
}

export function hasColorGradeChanges(params: {
  adjustments: ColorGradeAdjustments;
  wheels?: ColorWheels;
  curves?: ColorCurves;
  hsl?: ColorHsl;
}): boolean {
  return (
    hasColorGradeAdjustments(params.adjustments) ||
    hasColorWheels(params.wheels) ||
    hasColorCurves(params.curves) ||
    hasColorHslAdjustments(params.hsl)
  );
}

export function normalizeColorGradeSource(input: unknown): ColorGradeSource | undefined {
  if (!input || typeof input !== "object") return undefined;
  const { url, assetId, duration } = input as Record<string, unknown>;
  if (typeof url !== "string" || !url) return undefined;
  return {
    url,
    ...(typeof assetId === "string" && assetId ? { assetId } : {}),
    ...(typeof duration === "number" && Number.isFinite(duration) && duration > 0 ? { duration } : {}),
  };
}

export function normalizeColorGradeParams(input: unknown): ColorGradeParams | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const rawLut = raw.lut as Record<string, unknown> | null | undefined;
  const lut =
    rawLut && typeof rawLut === "object" && typeof rawLut.id === "string" && typeof rawLut.name === "string"
      ? { id: rawLut.id, name: rawLut.name }
      : undefined;
  const intensity =
    typeof raw.intensity === "number" && Number.isFinite(raw.intensity) ? clamp01(raw.intensity) : 1;
  const rawAdjustments =
    raw.adjustments && typeof raw.adjustments === "object"
      ? (raw.adjustments as Partial<ColorGradeAdjustments>)
      : undefined;
  const wheels = normalizeColorWheels(raw.wheels);
  const curves = normalizeColorCurves(raw.curves);
  const hsl = normalizeColorHsl(raw.hsl);
  const source = normalizeColorGradeSource(raw.source);
  return {
    ...(lut ? { lut } : {}),
    intensity,
    adjustments: clampColorGradeAdjustments(rawAdjustments),
    ...(wheels ? { wheels } : {}),
    ...(curves ? { curves } : {}),
    ...(hsl ? { hsl } : {}),
    ...(source ? { source } : {}),
  };
}

export function formatColorGradeAdjustmentValue(key: ColorGradeAdjustmentKey, value: number): string {
  const normalized = clampColorGradeAdjustment(key, value);
  if (normalized === 0) return "0";
  const magnitude = Math.abs(normalized);
  const text = key === "exposure" ? magnitude.toFixed(1) : String(magnitude);
  return `${normalized > 0 ? "+" : "\u2212"}${text}`;
}

const wheelUniformsCache = new WeakMap<ColorWheels, WheelUniforms>();

function resolveWheelUniforms(wheels: ColorWheels): WheelUniforms {
  let uniforms = wheelUniformsCache.get(wheels);
  if (!uniforms) {
    uniforms = buildWheelUniforms(wheels);
    wheelUniformsCache.set(wheels, uniforms);
  }
  return uniforms;
}

/** 与 lutRenderer 的片元着色器逐行对应：测试对照、亮度分布图和吸管都用它。 */
export function applyColorGradeBeforeCurves(lut: CubeLut, rgb: Rgb, grade: ColorGradeRenderParams): Rgb {
  const { exposure, temperature, contrast, saturation } = grade.adjustments;
  const k = temperature / 100;
  const gain = 2 ** exposure;
  const whiteBalance: Rgb = [1 + 0.1 * k, 1, 1 - 0.1 * k];
  const pre = rgb.map((c, i) => linearToSrgb(srgbToLinear(c) * gain * whiteBalance[i])) as Rgb;
  const graded = sampleLut(lut, pre);
  const mixed = pre.map((c, i) => c + (graded[i] - c) * grade.intensity);
  const factor = 2 ** (contrast / 100);
  const contrasted = mixed.map((c) => (c - 0.5) * factor + 0.5);
  const luma = 0.2126 * contrasted[0] + 0.7152 * contrasted[1] + 0.0722 * contrasted[2];
  const sat = 1 + saturation / 100;
  const saturated = contrasted.map((c) => clamp01(luma + (c - luma) * sat)) as Rgb;
  if (!grade.wheels || !hasColorWheels(grade.wheels)) return saturated;
  return applyWheelsToRgb(saturated, resolveWheelUniforms(grade.wheels));
}

export function applyColorGradeBeforeHsl(
  lut: CubeLut,
  rgb: Rgb,
  grade: ColorGradeRenderParams,
  curveTable?: Float32Array,
): Rgb {
  const base = applyColorGradeBeforeCurves(lut, rgb, grade);
  if (!hasColorCurves(grade.curves)) return base;
  return applyCurvesToRgb(curveTable ?? buildCurveTable(grade.curves), base);
}

export function applyColorGradeToRgb(lut: CubeLut, rgb: Rgb, grade: ColorGradeRenderParams): Rgb {
  return applyHslToRgb(applyColorGradeBeforeHsl(lut, rgb, grade), grade.hsl).map(clamp01) as Rgb;
}

export const COLOR_GRADE_HISTOGRAM_BINS = 128;

/** 曲线横轴是「进入曲线前」的值，分布图必须基于同一阶段的画面。 */
export function buildCurveInputHistogram(
  pixels: ArrayLike<number>,
  lut: CubeLut,
  grade: ColorGradeRenderParams,
): Float32Array {
  const bins = new Float32Array(COLOR_GRADE_HISTOGRAM_BINS);
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const [r, g, b] = applyColorGradeBeforeCurves(
      lut,
      [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255],
      grade,
    );
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    bins[Math.min(COLOR_GRADE_HISTOGRAM_BINS - 1, Math.floor(luma * COLOR_GRADE_HISTOGRAM_BINS))] += 1;
  }
  let max = 0;
  for (const value of bins) max = Math.max(max, value);
  if (max > 0) for (let i = 0; i < bins.length; i++) bins[i] /= max;
  return bins;
}
