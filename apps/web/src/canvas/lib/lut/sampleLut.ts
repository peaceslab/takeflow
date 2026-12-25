import type { CubeLut } from "./parseCube";

export type Rgb = [number, number, number];

/** 与着色器一致的三线性插值，供测试校验 LUT 数据与强度混合。 */
export function sampleLut(lut: CubeLut, rgb: Rgb): Rgb {
  const n = lut.size;
  const pos = rgb.map((value, axis) => {
    const t = (value - lut.domainMin[axis]) / (lut.domainMax[axis] - lut.domainMin[axis]);
    return Math.min(Math.max(t, 0), 1) * (n - 1);
  });
  const lo = pos.map((p) => Math.floor(p));
  const hi = lo.map((l) => Math.min(l + 1, n - 1));
  const f = pos.map((p, axis) => p - lo[axis]);
  const at = (r: number, g: number, b: number, c: number) => lut.data[((b * n + g) * n + r) * 3 + c];

  const out: Rgb = [0, 0, 0];
  for (let c = 0; c < 3; c += 1) {
    const c00 = at(lo[0], lo[1], lo[2], c) * (1 - f[0]) + at(hi[0], lo[1], lo[2], c) * f[0];
    const c10 = at(lo[0], hi[1], lo[2], c) * (1 - f[0]) + at(hi[0], hi[1], lo[2], c) * f[0];
    const c01 = at(lo[0], lo[1], hi[2], c) * (1 - f[0]) + at(hi[0], lo[1], hi[2], c) * f[0];
    const c11 = at(lo[0], hi[1], hi[2], c) * (1 - f[0]) + at(hi[0], hi[1], hi[2], c) * f[0];
    const c0 = c00 * (1 - f[1]) + c10 * f[1];
    const c1 = c01 * (1 - f[1]) + c11 * f[1];
    out[c] = c0 * (1 - f[2]) + c1 * f[2];
  }
  return out;
}

export function applyLutToRgb(lut: CubeLut, rgb: Rgb, intensity: number): Rgb {
  const graded = sampleLut(lut, rgb);
  return rgb.map((value, i) => value + (graded[i] - value) * intensity) as Rgb;
}
