import type { Rgb } from "@canvas/lib/lut/sampleLut";
import { clamp01, linearToSrgb, smoothstep, srgbToLinear } from "./colorMath";

export type HslBand = "red" | "orange" | "yellow" | "green" | "aqua" | "blue" | "purple" | "magenta";
export type HslAdjustmentKey = "hue" | "saturation" | "lightness";

export interface HslBandAdjustment {
  hue: number;
  saturation: number;
  lightness: number;
}

export type ColorHsl = Partial<Record<HslBand, HslBandAdjustment>>;

export const HSL_BANDS = [
  "red",
  "orange",
  "yellow",
  "green",
  "aqua",
  "blue",
  "purple",
  "magenta",
] as const satisfies readonly HslBand[];

export const HSL_ADJUSTMENT_KEYS = [
  "hue",
  "saturation",
  "lightness",
] as const satisfies readonly HslAdjustmentKey[];

/** 与着色器 HSL_CENTERS 一致；最后一段从品红 300° 回到红 360°。 */
export const HSL_BAND_CENTERS: readonly number[] = [0, 30, 60, 120, 180, 240, 270, 300];
export const HSL_HUE_SHIFT_DEGREES = 30;
export const HSL_PICKER_MIN_SATURATION = 0.08;
const HSL_VALUE_LIMIT = 100;

export const ZERO_HSL_ADJUSTMENT: HslBandAdjustment = Object.freeze({
  hue: 0,
  saturation: 0,
  lightness: 0,
});

export function clampHslValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(Math.min(Math.max(value, -HSL_VALUE_LIMIT), HSL_VALUE_LIMIT));
  return rounded === 0 ? 0 : rounded;
}

export function isHslBandAdjusted(adjustment?: HslBandAdjustment): boolean {
  return Boolean(
    adjustment &&
      (adjustment.hue !== 0 || adjustment.saturation !== 0 || adjustment.lightness !== 0),
  );
}

export function normalizeColorHsl(input: unknown): ColorHsl | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const result: ColorHsl = {};
  for (const band of HSL_BANDS) {
    const value = raw[band];
    if (!value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    const read = (key: HslAdjustmentKey) =>
      typeof entry[key] === "number" ? clampHslValue(entry[key] as number) : 0;
    const adjustment = { hue: read("hue"), saturation: read("saturation"), lightness: read("lightness") };
    if (isHslBandAdjusted(adjustment)) result[band] = adjustment;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function hasColorHslAdjustments(hsl?: ColorHsl): boolean {
  return Boolean(hsl && HSL_BANDS.some((band) => isHslBandAdjusted(hsl[band])));
}

export function formatHslValue(value: number): string {
  const normalized = clampHslValue(value);
  if (normalized === 0) return "0";
  return `${normalized > 0 ? "+" : "\u2212"}${Math.abs(normalized)}`;
}

export function hslBandWeights(hueDegrees: number): number[] {
  const hue = ((hueDegrees % 360) + 360) % 360;
  const weights = new Array<number>(HSL_BANDS.length).fill(0);
  for (let i = 0; i < HSL_BANDS.length; i++) {
    const start = HSL_BAND_CENTERS[i];
    const end = i + 1 < HSL_BANDS.length ? HSL_BAND_CENTERS[i + 1] : 360;
    if (hue < start || hue >= end) continue;
    const next = (1 - Math.cos((Math.PI * (hue - start)) / (end - start))) / 2;
    weights[i] += 1 - next;
    weights[(i + 1) % HSL_BANDS.length] += next;
    break;
  }
  return weights;
}

export function rgbToHsv([r, g, b]: Rgb): [h: number, s: number, v: number] {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let hue = 0;
  if (delta > 1e-6) {
    if (max === r) hue = ((((g - b) / delta) % 6) + 6) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue *= 60;
  }
  return [hue, max > 1e-6 ? delta / max : 0, max];
}

export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
  };
  return [channel(5), channel(3), channel(1)];
}

/** 与 lutRenderer 片元着色器的 applyHsl 逐行对应。 */
export function applyHslToRgb(rgb: Rgb, hsl?: ColorHsl): Rgb {
  if (!hsl || !hasColorHslAdjustments(hsl)) return rgb;
  const [h, s, v] = rgbToHsv(rgb);
  const k = smoothstep(0.02, 0.15, s);
  const weights = hslBandWeights(h);
  let deltaHue = 0;
  let deltaSaturation = 0;
  let deltaLightness = 0;
  HSL_BANDS.forEach((band, i) => {
    const adjustment = hsl[band] ?? ZERO_HSL_ADJUSTMENT;
    const weight = weights[i] * k;
    deltaHue += weight * adjustment.hue;
    deltaSaturation += weight * adjustment.saturation;
    deltaLightness += weight * adjustment.lightness;
  });
  const hue = (((h + (deltaHue / 100) * HSL_HUE_SHIFT_DEGREES) % 360) + 360) % 360;
  const saturation = clamp01(s * (1 + deltaSaturation / 100));
  const gain = 2 ** (deltaLightness / 100);
  return hsvToRgb(hue, saturation, v).map((c) => linearToSrgb(srgbToLinear(c) * gain)) as Rgb;
}

export function pickHslBand(rgb: Rgb): HslBand | null {
  const [h, s] = rgbToHsv(rgb);
  if (s < HSL_PICKER_MIN_SATURATION) return null;
  const weights = hslBandWeights(h);
  let best = 0;
  for (let i = 1; i < weights.length; i++) if (weights[i] > weights[best]) best = i;
  return HSL_BANDS[best];
}

export function buildHslUniform(hsl?: ColorHsl): Float32Array {
  const values = new Float32Array(HSL_BANDS.length * 3);
  HSL_BANDS.forEach((band, i) => {
    const adjustment = hsl?.[band] ?? ZERO_HSL_ADJUSTMENT;
    values[i * 3] = adjustment.hue;
    values[i * 3 + 1] = adjustment.saturation;
    values[i * 3 + 2] = adjustment.lightness;
  });
  return values;
}
