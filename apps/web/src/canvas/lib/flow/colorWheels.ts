import type { Rgb } from "@canvas/lib/lut/sampleLut";
import { hsvToRgb } from "./colorHsl";
import { clamp01 } from "./colorMath";

export type WheelZone = "shadows" | "midtones" | "highlights";

/** 存坐标而不存角度：方向键每次正好 ±1，不会因来回换算跳动。y 向上为正。 */
export interface ColorWheel {
  x: number;
  y: number;
  luma: number;
}

export type ColorWheels = Partial<Record<WheelZone, ColorWheel>>;

export interface WheelUniforms {
  lift: Rgb;
  gamma: Rgb;
  gain: Rgb;
}

export const WHEEL_ZONES = ["shadows", "midtones", "highlights"] as const satisfies readonly WheelZone[];
export const WHEEL_RADIUS = 100;
export const WHEEL_LIFT_SCALE = 0.2;
export const WHEEL_GAMMA_SCALE = 0.5;
export const WHEEL_GAIN_SCALE = 0.5;
export const WHEEL_FINE_FACTOR = 0.25;

export const ZERO_COLOR_WHEEL: ColorWheel = Object.freeze({ x: 0, y: 0, luma: 0 });

const toInteger = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  return rounded === 0 ? 0 : rounded;
};

const truncate = (value: number) => {
  const truncated = Math.trunc(value);
  return truncated === 0 ? 0 : truncated;
};

const WHEEL_PRESS_TOLERANCE = 1.05;

/** 把相对色环矩形的指针位置换成圆盘坐标。圆外 5% 仍算按下，四个角不算。 */
export function readWheelPress(
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
): { x: number; y: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  const x = ((offsetX / width) * 2 - 1) * WHEEL_RADIUS;
  const y = (1 - (offsetY / height) * 2) * WHEEL_RADIUS;
  const length = Math.hypot(x, y);
  if (length > WHEEL_RADIUS * WHEEL_PRESS_TOLERANCE) return null;
  if (length <= WHEEL_RADIUS) return { x, y };
  return { x: (x * WHEEL_RADIUS) / length, y: (y * WHEEL_RADIUS) / length };
}

export function clampWheelPoint(x: number, y: number): { x: number; y: number } {
  const px = toInteger(x);
  const py = toInteger(y);
  const length = Math.hypot(px, py);
  if (length <= WHEEL_RADIUS) return { x: px, y: py };
  return { x: truncate((px / length) * WHEEL_RADIUS), y: truncate((py / length) * WHEEL_RADIUS) };
}

export function clampWheelLuma(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return toInteger(Math.min(Math.max(value, -WHEEL_RADIUS), WHEEL_RADIUS));
}

export function isWheelAdjusted(wheel?: ColorWheel): boolean {
  return Boolean(wheel && (wheel.x !== 0 || wheel.y !== 0 || wheel.luma !== 0));
}

export function normalizeColorWheels(input: unknown): ColorWheels | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const result: ColorWheels = {};
  for (const zone of WHEEL_ZONES) {
    const value = raw[zone];
    if (!value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    const read = (key: keyof ColorWheel) => (typeof entry[key] === "number" ? (entry[key] as number) : 0);
    const wheel = { ...clampWheelPoint(read("x"), read("y")), luma: clampWheelLuma(read("luma")) };
    if (isWheelAdjusted(wheel)) result[zone] = wheel;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function hasColorWheels(wheels?: ColorWheels): boolean {
  return Boolean(wheels && WHEEL_ZONES.some((zone) => isWheelAdjusted(wheels[zone])));
}

export function wheelPolar(x: number, y: number): { hue: number; strength: number } {
  const strength = Math.round(Math.min(Math.hypot(x, y), WHEEL_RADIUS));
  if (strength === 0) return { hue: 0, strength: 0 };
  const degrees = (Math.atan2(y, x) * 180) / Math.PI;
  return { hue: Math.round((degrees + 360) % 360) % 360, strength };
}

export function formatWheelLuma(value: number): string {
  const normalized = clampWheelLuma(value);
  if (normalized === 0) return "0";
  return `${normalized > 0 ? "+" : "\u2212"}${Math.abs(normalized)}`;
}

const luma709 = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** 只改颜色、不改 Rec.709 亮度的单位偏色向量，乘以强度。 */
function wheelOffset({ x, y }: ColorWheel): Rgb {
  const length = Math.hypot(x, y);
  if (length === 0) return [0, 0, 0];
  const strength = Math.min(length, WHEEL_RADIUS) / WHEEL_RADIUS;
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const pure = hsvToRgb(hue, 1, 1);
  const luma = luma709(pure);
  const chroma = pure.map((c) => c - luma);
  const peak = Math.max(...chroma.map(Math.abs));
  return chroma.map((c) => (strength * c) / peak) as Rgb;
}

/** 与 lutRenderer 片元着色器的 u_lift / u_gamma / u_gain 一一对应。 */
export function buildWheelUniforms(wheels?: ColorWheels): WheelUniforms {
  const shadows = wheels?.shadows ?? ZERO_COLOR_WHEEL;
  const midtones = wheels?.midtones ?? ZERO_COLOR_WHEEL;
  const highlights = wheels?.highlights ?? ZERO_COLOR_WHEEL;
  return {
    lift: wheelOffset(shadows).map((o) => WHEEL_LIFT_SCALE * (o + shadows.luma / 100)) as Rgb,
    gamma: wheelOffset(midtones).map((o) => 2 ** -(WHEEL_GAMMA_SCALE * (o + midtones.luma / 100))) as Rgb,
    gain: wheelOffset(highlights).map((o) =>
      Math.max(0, 1 + WHEEL_GAIN_SCALE * (o + highlights.luma / 100)),
    ) as Rgb,
  };
}

/** 与片元着色器 applyWheels 逐行对应：暗部不动白点，亮部不动黑点，中间调不动 0 和 1。 */
export function applyWheelsToRgb(rgb: Rgb, { lift, gamma, gain }: WheelUniforms): Rgb {
  return rgb.map((v, i) => {
    const lifted = v + lift[i] * (1 - v);
    return clamp01(clamp01(lifted * gain[i]) ** gamma[i]);
  }) as Rgb;
}
