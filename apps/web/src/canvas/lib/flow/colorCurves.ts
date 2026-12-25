import type { Rgb } from "@canvas/lib/lut/sampleLut";
import { clamp01 } from "./colorMath";

export type CurvePoint = [x: number, y: number];
export type CurveChannel = "master" | "red" | "green" | "blue";
export type ColorCurves = Partial<Record<CurveChannel, CurvePoint[]>>;
export type CurvePresetId = "contrast" | "soft" | "fade" | "tameHighlights";

export const CURVE_CHANNELS = ["master", "red", "green", "blue"] as const satisfies readonly CurveChannel[];
export const CURVE_MAX_POINTS = 8;
export const CURVE_MIN_GAP = 0.02;
export const CURVE_TABLE_SIZE = 256;
export const IDENTITY_CURVE: readonly CurvePoint[] = Object.freeze([
  [0, 0],
  [1, 1],
] as CurvePoint[]);

export const CURVE_PRESET_IDS = [
  "contrast",
  "soft",
  "fade",
  "tameHighlights",
] as const satisfies readonly CurvePresetId[];

export const CURVE_PRESETS: Record<CurvePresetId, CurvePoint[]> = {
  contrast: [[0, 0], [0.25, 0.2], [0.75, 0.8], [1, 1]],
  soft: [[0, 0.05], [0.25, 0.28], [0.75, 0.72], [1, 0.95]],
  fade: [[0, 0.1], [0.3, 0.32], [0.7, 0.72], [1, 0.95]],
  tameHighlights: [[0, 0], [0.5, 0.5], [0.85, 0.78], [1, 0.88]],
};

/** 坐标保留 3 位小数后再比间隔，浮点误差会让恰好 0.02 的间隔差一点点。 */
const GAP_EPSILON = 1e-9;

const round3 = (value: number) => {
  const rounded = Math.round(clamp01(value) * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
};

function isPointLike(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  );
}

export function isIdentityCurve(points?: readonly CurvePoint[]): boolean {
  if (!points) return true;
  return (
    points.length === 2 &&
    points[0][0] === 0 &&
    points[0][1] === 0 &&
    points[1][0] === 1 &&
    points[1][1] === 1
  );
}

export function normalizeCurvePoints(input: unknown): CurvePoint[] | null {
  if (!Array.isArray(input)) return null;
  const sorted = input
    .filter(isPointLike)
    .map(([x, y]): CurvePoint => [round3(x), round3(y)])
    .sort((a, b) => a[0] - b[0]);
  const unique: CurvePoint[] = [];
  for (const point of sorted) {
    if (unique.length > 0 && unique[unique.length - 1][0] === point[0]) continue;
    unique.push(point);
  }
  if (unique.length < 2) return null;

  const kept: CurvePoint[] = [[0, unique[0][1]]];
  for (const point of unique.slice(1, -1)) {
    if (kept.length >= CURVE_MAX_POINTS - 1) break;
    const gapBefore = point[0] - kept[kept.length - 1][0];
    const gapAfter = 1 - point[0];
    if (gapBefore + GAP_EPSILON < CURVE_MIN_GAP || gapAfter + GAP_EPSILON < CURVE_MIN_GAP) continue;
    kept.push(point);
  }
  kept.push([1, unique[unique.length - 1][1]]);
  return isIdentityCurve(kept) ? null : kept;
}

export function normalizeColorCurves(input: unknown): ColorCurves | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const result: ColorCurves = {};
  for (const channel of CURVE_CHANNELS) {
    const points = normalizeCurvePoints(raw[channel]);
    if (points) result[channel] = points;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function hasColorCurves(curves?: ColorCurves): boolean {
  return Boolean(curves && CURVE_CHANNELS.some((channel) => !isIdentityCurve(curves[channel])));
}

/** Fritsch–Carlson 单调三次：相邻点之间不出现超出两点范围的鼓包。 */
export function createCurveEvaluator(points: readonly CurvePoint[]): (x: number) => number {
  const n = points.length;
  if (n < 2) return clamp01;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const slopes: number[] = [];
  for (let k = 0; k < n - 1; k++) slopes.push((ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]));
  const tangents = new Array<number>(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let k = 1; k < n - 1; k++) {
    tangents[k] = slopes[k - 1] * slopes[k] <= 0 ? 0 : (slopes[k - 1] + slopes[k]) / 2;
  }
  for (let k = 0; k < n - 1; k++) {
    if (slopes[k] === 0) {
      tangents[k] = 0;
      tangents[k + 1] = 0;
      continue;
    }
    const a = tangents[k] / slopes[k];
    const b = tangents[k + 1] / slopes[k];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      tangents[k] = tau * a * slopes[k];
      tangents[k + 1] = tau * b * slopes[k];
    }
  }
  return (input) => {
    const x = clamp01(input);
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k];
    const t = (x - xs[k]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const y =
      (2 * t3 - 3 * t2 + 1) * ys[k] +
      (t3 - 2 * t2 + t) * h * tangents[k] +
      (-2 * t3 + 3 * t2) * ys[k + 1] +
      (t3 - t2) * h * tangents[k + 1];
    return clamp01(y);
  };
}

/** 每个像素 4 个值：R = 红、G = 绿、B = 蓝、A = 亮度，与着色器的 u_curves 纹理一致。 */
export function buildCurveTable(curves?: ColorCurves): Float32Array {
  const red = createCurveEvaluator(curves?.red ?? IDENTITY_CURVE);
  const green = createCurveEvaluator(curves?.green ?? IDENTITY_CURVE);
  const blue = createCurveEvaluator(curves?.blue ?? IDENTITY_CURVE);
  const master = createCurveEvaluator(curves?.master ?? IDENTITY_CURVE);
  const table = new Float32Array(CURVE_TABLE_SIZE * 4);
  for (let i = 0; i < CURVE_TABLE_SIZE; i++) {
    const x = i / (CURVE_TABLE_SIZE - 1);
    table[i * 4] = red(x);
    table[i * 4 + 1] = green(x);
    table[i * 4 + 2] = blue(x);
    table[i * 4 + 3] = master(x);
  }
  return table;
}

export function sampleCurveTable(table: Float32Array, channel: 0 | 1 | 2 | 3, x: number): number {
  const position = clamp01(x) * (CURVE_TABLE_SIZE - 1);
  const i0 = Math.floor(position);
  const i1 = Math.min(i0 + 1, CURVE_TABLE_SIZE - 1);
  const t = position - i0;
  const a = table[i0 * 4 + channel];
  return a + (table[i1 * 4 + channel] - a) * t;
}

export function applyCurvesToRgb(table: Float32Array, rgb: Rgb): Rgb {
  return [
    sampleCurveTable(table, 0, sampleCurveTable(table, 3, rgb[0])),
    sampleCurveTable(table, 1, sampleCurveTable(table, 3, rgb[1])),
    sampleCurveTable(table, 2, sampleCurveTable(table, 3, rgb[2])),
  ];
}
