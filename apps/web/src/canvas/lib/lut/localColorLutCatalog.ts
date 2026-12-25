import type { ColorLutCategoryOption, ColorLutPreset } from "@canvas/lib/api/colorLuts";

const LUT_SIZE = 17;
const CUBE_SUFFIX = ".cube";

type Rgb = [number, number, number];

interface LookParams {
  exposure?: number;
  temperature?: number;
  tint?: number;
  contrast?: number;
  saturation?: number;
  fade?: number;
  lift?: Rgb;
  gamma?: Rgb;
  gain?: Rgb;
  shadowTint?: Rgb;
  highlightTint?: Rgb;
  splitAmount?: number;
  hueShift?: number;
  bw?: boolean;
  bwMix?: Rgb;
}

interface LocalColorLutLook {
  id: string;
  name: string;
  nameEn: string;
  categoryId: string;
  look: LookParams;
}

const CATEGORIES: ColorLutCategoryOption[] = [
  { id: "cinematic", name: "电影感", nameEn: "Cinematic" },
  { id: "film", name: "胶片", nameEn: "Film" },
  { id: "bw", name: "黑白", nameEn: "Black & White" },
  { id: "stylized", name: "风格化", nameEn: "Stylized" },
];

const LOOKS: LocalColorLutLook[] = [
  {
    id: "teal-orange",
    name: "青橙电影",
    nameEn: "Teal & Orange",
    categoryId: "cinematic",
    look: {
      contrast: 0.18,
      saturation: 0.08,
      temperature: 0.06,
      shadowTint: [0.28, 0.46, 0.58],
      highlightTint: [0.72, 0.52, 0.32],
      splitAmount: 0.42,
    },
  },
  {
    id: "night-city",
    name: "暗夜都市",
    nameEn: "Night City",
    categoryId: "cinematic",
    look: {
      exposure: -0.12,
      contrast: 0.28,
      saturation: 0.12,
      temperature: -0.18,
      tint: 0.08,
      lift: [0.02, 0.03, 0.06],
      gain: [0.92, 0.96, 1.08],
      shadowTint: [0.22, 0.28, 0.55],
      highlightTint: [0.62, 0.38, 0.72],
      splitAmount: 0.36,
    },
  },
  {
    id: "epic-dark",
    name: "史诗暗调",
    nameEn: "Epic Dark",
    categoryId: "cinematic",
    look: {
      exposure: -0.18,
      contrast: 0.32,
      saturation: -0.16,
      temperature: 0.1,
      lift: [0.03, 0.025, 0.02],
      gamma: [0.92, 0.9, 0.88],
      gain: [1.04, 0.98, 0.9],
      shadowTint: [0.32, 0.3, 0.28],
      highlightTint: [0.7, 0.58, 0.4],
      splitAmount: 0.28,
    },
  },
  {
    id: "soft-portrait",
    name: "柔光人像",
    nameEn: "Soft Portrait",
    categoryId: "cinematic",
    look: {
      exposure: 0.08,
      contrast: -0.12,
      saturation: -0.06,
      temperature: 0.14,
      tint: 0.06,
      fade: 0.08,
      gamma: [1.06, 1.04, 1.02],
      highlightTint: [0.68, 0.56, 0.48],
      splitAmount: 0.16,
    },
  },
  {
    id: "kodak-gold",
    name: "柯达暖金",
    nameEn: "Kodak Gold",
    categoryId: "film",
    look: {
      contrast: 0.1,
      saturation: 0.06,
      temperature: 0.28,
      tint: -0.04,
      fade: 0.06,
      gain: [1.08, 1.02, 0.86],
      highlightTint: [0.78, 0.62, 0.32],
      splitAmount: 0.22,
    },
  },
  {
    id: "fuji-chrome",
    name: "富士青绿",
    nameEn: "Fuji Chrome",
    categoryId: "film",
    look: {
      contrast: 0.16,
      saturation: 0.1,
      temperature: -0.12,
      tint: -0.1,
      gain: [0.94, 1.04, 1.02],
      shadowTint: [0.3, 0.46, 0.5],
      highlightTint: [0.62, 0.7, 0.58],
      splitAmount: 0.26,
    },
  },
  {
    id: "faded-print",
    name: "褪色胶片",
    nameEn: "Faded Print",
    categoryId: "film",
    look: {
      contrast: -0.08,
      saturation: -0.22,
      temperature: 0.08,
      tint: 0.1,
      fade: 0.18,
      lift: [0.08, 0.07, 0.09],
      gamma: [1.08, 1.04, 1.1],
    },
  },
  {
    id: "polaroid",
    name: "宝丽来",
    nameEn: "Polaroid",
    categoryId: "film",
    look: {
      exposure: 0.1,
      contrast: -0.16,
      saturation: -0.1,
      temperature: 0.18,
      fade: 0.14,
      lift: [0.1, 0.08, 0.06],
      gain: [1.04, 0.98, 0.9],
      highlightTint: [0.76, 0.68, 0.52],
      splitAmount: 0.18,
    },
  },
  {
    id: "classic-mono",
    name: "经典黑白",
    nameEn: "Classic Mono",
    categoryId: "bw",
    look: { contrast: 0.12, bw: true, bwMix: [0.3, 0.59, 0.11] },
  },
  {
    id: "hard-mono",
    name: "高反差黑白",
    nameEn: "Hard Mono",
    categoryId: "bw",
    look: { contrast: 0.42, exposure: -0.04, bw: true, bwMix: [0.34, 0.5, 0.16] },
  },
  {
    id: "silver-film",
    name: "银盐胶片",
    nameEn: "Silver Film",
    categoryId: "bw",
    look: {
      contrast: 0.2,
      fade: 0.05,
      temperature: -0.08,
      bw: true,
      bwMix: [0.26, 0.54, 0.2],
      lift: [0.03, 0.035, 0.045],
    },
  },
  {
    id: "soft-gray",
    name: "柔灰",
    nameEn: "Soft Gray",
    categoryId: "bw",
    look: {
      contrast: -0.18,
      fade: 0.12,
      bw: true,
      bwMix: [0.28, 0.6, 0.12],
      lift: [0.1, 0.1, 0.1],
    },
  },
  {
    id: "japanese-airy",
    name: "日系清新",
    nameEn: "Japanese Airy",
    categoryId: "stylized",
    look: {
      exposure: 0.16,
      contrast: -0.14,
      saturation: -0.12,
      temperature: -0.08,
      fade: 0.1,
      gamma: [1.1, 1.12, 1.14],
      highlightTint: [0.62, 0.7, 0.74],
      splitAmount: 0.14,
    },
  },
  {
    id: "hk-vintage",
    name: "港风复古",
    nameEn: "HK Vintage",
    categoryId: "stylized",
    look: {
      contrast: 0.08,
      saturation: -0.08,
      temperature: 0.22,
      tint: -0.16,
      fade: 0.12,
      gain: [1.06, 1.02, 0.82],
      shadowTint: [0.38, 0.42, 0.28],
      highlightTint: [0.74, 0.64, 0.36],
      splitAmount: 0.3,
    },
  },
  {
    id: "cyber-neon",
    name: "赛博霓虹",
    nameEn: "Cyber Neon",
    categoryId: "stylized",
    look: {
      contrast: 0.26,
      saturation: 0.28,
      temperature: -0.1,
      tint: 0.16,
      hueShift: 8,
      shadowTint: [0.18, 0.42, 0.62],
      highlightTint: [0.78, 0.28, 0.7],
      splitAmount: 0.4,
    },
  },
  {
    id: "nordic-cool",
    name: "北欧冷调",
    nameEn: "Nordic Cool",
    categoryId: "stylized",
    look: {
      contrast: 0.06,
      saturation: -0.18,
      temperature: -0.26,
      tint: -0.04,
      fade: 0.04,
      gain: [0.94, 0.98, 1.08],
      shadowTint: [0.34, 0.4, 0.5],
      highlightTint: [0.62, 0.68, 0.74],
      splitAmount: 0.22,
    },
  },
  {
    id: "desert-sun",
    name: "沙漠暖阳",
    nameEn: "Desert Sun",
    categoryId: "stylized",
    look: {
      exposure: 0.06,
      contrast: 0.14,
      saturation: 0.04,
      temperature: 0.34,
      tint: -0.06,
      gain: [1.1, 0.98, 0.8],
      shadowTint: [0.46, 0.34, 0.24],
      highlightTint: [0.82, 0.64, 0.34],
      splitAmount: 0.32,
    },
  },
  {
    id: "dream-violet",
    name: "梦幻粉紫",
    nameEn: "Dream Violet",
    categoryId: "stylized",
    look: {
      exposure: 0.08,
      contrast: -0.08,
      saturation: 0.06,
      temperature: 0.04,
      tint: 0.22,
      fade: 0.08,
      hueShift: -6,
      shadowTint: [0.42, 0.3, 0.52],
      highlightTint: [0.76, 0.58, 0.74],
      splitAmount: 0.28,
    },
  },
];

const cubeCache = new Map<string, string>();
const lookById = new Map(LOOKS.map((item) => [item.id, item]));
const categoryById = new Map(CATEGORIES.map((item) => [item.id, item]));

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function luma([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgbToHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta < 1e-6) return [0, 0, lightness];
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = 0;
  if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) / 6;
  else if (max === g) hue = ((b - r) / delta + 2) / 6;
  else hue = ((r - g) / delta + 4) / 6;
  return [hue, saturation, lightness];
}

function hueToRgb(p: number, q: number, t: number): number {
  let tone = t;
  if (tone < 0) tone += 1;
  if (tone > 1) tone -= 1;
  if (tone < 1 / 6) return p + (q - p) * 6 * tone;
  if (tone < 1 / 2) return q;
  if (tone < 2 / 3) return p + (q - p) * (2 / 3 - tone) * 6;
  return p;
}

function hslToRgb([h, s, l]: Rgb): Rgb {
  if (s < 1e-6) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hueToRgb(p, q, h + 1 / 3), hueToRgb(p, q, h), hueToRgb(p, q, h - 1 / 3)];
}

function applyLiftGammaGain(channel: number, lift: number, gamma: number, gain: number): number {
  const lifted = channel * gain + lift * (1 - channel);
  return Math.pow(Math.max(lifted, 0), 1 / Math.max(gamma, 0.05));
}

function applyLook(rgb: Rgb, look: LookParams): Rgb {
  const exposure = 2 ** (look.exposure ?? 0);
  let r = rgb[0] * exposure;
  let g = rgb[1] * exposure;
  let b = rgb[2] * exposure;

  const temperature = look.temperature ?? 0;
  const tint = look.tint ?? 0;
  r *= 1 + temperature * 0.18;
  g *= 1 + tint * 0.1;
  b *= 1 - temperature * 0.18;

  const lift = look.lift ?? [0, 0, 0];
  const gamma = look.gamma ?? [1, 1, 1];
  const gain = look.gain ?? [1, 1, 1];
  r = applyLiftGammaGain(r, lift[0], gamma[0], gain[0]);
  g = applyLiftGammaGain(g, lift[1], gamma[1], gain[1]);
  b = applyLiftGammaGain(b, lift[2], gamma[2], gain[2]);

  const contrast = 1 + (look.contrast ?? 0);
  r = (r - 0.5) * contrast + 0.5;
  g = (g - 0.5) * contrast + 0.5;
  b = (b - 0.5) * contrast + 0.5;

  if (look.hueShift) {
    const hsl = rgbToHsl([clamp01(r), clamp01(g), clamp01(b)]);
    hsl[0] = (hsl[0] + look.hueShift / 360 + 1) % 1;
    [r, g, b] = hslToRgb(hsl);
  }

  const saturation = 1 + (look.saturation ?? 0);
  const mid = luma([r, g, b]);
  r = mid + (r - mid) * saturation;
  g = mid + (g - mid) * saturation;
  b = mid + (b - mid) * saturation;

  const splitAmount = look.splitAmount ?? 0;
  if (splitAmount > 0) {
    const y = clamp01(luma([r, g, b]));
    const shadowW = (1 - y) ** 2 * splitAmount;
    const highlightW = y ** 2 * splitAmount;
    const shadow = look.shadowTint ?? [0.5, 0.5, 0.5];
    const highlight = look.highlightTint ?? [0.5, 0.5, 0.5];
    r += (shadow[0] - 0.5) * shadowW + (highlight[0] - 0.5) * highlightW;
    g += (shadow[1] - 0.5) * shadowW + (highlight[1] - 0.5) * highlightW;
    b += (shadow[2] - 0.5) * shadowW + (highlight[2] - 0.5) * highlightW;
  }

  const fade = look.fade ?? 0;
  if (fade > 0) {
    r = r * (1 - fade) + 0.14 * fade;
    g = g * (1 - fade) + 0.13 * fade;
    b = b * (1 - fade) + 0.12 * fade;
  }

  if (look.bw) {
    const mix = look.bwMix ?? [0.2126, 0.7152, 0.0722];
    const gray = mix[0] * r + mix[1] * g + mix[2] * b;
    r = gray;
    g = gray;
    b = gray;
  }

  return [clamp01(r), clamp01(g), clamp01(b)];
}

function formatChannel(value: number): string {
  return value.toFixed(6);
}

export function listLocalColorLutCategories(): ColorLutCategoryOption[] {
  return CATEGORIES;
}

export function listLocalColorLutPresets(): ColorLutPreset[] {
  return LOOKS.map((item) => {
    const category = categoryById.get(item.categoryId);
    return {
      id: item.id,
      name: item.name,
      nameEn: item.nameEn,
      categoryId: item.categoryId,
      categoryName: category?.name ?? item.categoryId,
      categoryNameEn: category?.nameEn ?? null,
      lutUrl: `/api/canvas/color-luts/${item.id}${CUBE_SUFFIX}`,
      lutSize: LUT_SIZE,
      thumbnailUrl: "",
    };
  });
}

export function renderLocalColorLutCube(fileName: string): string | null {
  const id = fileName.endsWith(CUBE_SUFFIX) ? fileName.slice(0, -CUBE_SUFFIX.length) : fileName;
  const cached = cubeCache.get(id);
  if (cached) return cached;
  const look = lookById.get(id);
  if (!look) return null;

  const lines = [`TITLE "${look.name}"`, `LUT_3D_SIZE ${LUT_SIZE}`];
  const last = LUT_SIZE - 1;
  for (let b = 0; b < LUT_SIZE; b += 1) {
    for (let g = 0; g < LUT_SIZE; g += 1) {
      for (let r = 0; r < LUT_SIZE; r += 1) {
        const graded = applyLook([r / last, g / last, b / last], look.look);
        lines.push(`${formatChannel(graded[0])} ${formatChannel(graded[1])} ${formatChannel(graded[2])}`);
      }
    }
  }
  const cube = `${lines.join("\n")}\n`;
  cubeCache.set(id, cube);
  return cube;
}
