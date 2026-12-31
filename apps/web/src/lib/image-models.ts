export type ImageResolution = "1K" | "1.5K" | "2K" | "3K" | "4K";
export type ImageRatio =
  | "21:9"
  | "16:9"
  | "3:2"
  | "4:3"
  | "1:1"
  | "3:4"
  | "2:3"
  | "9:16";
export type ImageQuality = "low" | "medium" | "high";

export type ImageModelSpec = {
  id: string;
  name: string;
  resolutions: ImageResolution[];
  qualities: ImageQuality[];
  maxReferences?: number;
};

export const IMAGE_RATIOS: ImageRatio[] = [
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
  "1:1",
];

function snap16(value: number) {
  return Math.max(16, Math.round(value / 16) * 16);
}

const LONG_EDGE: Record<ImageResolution, number> = {
  "1K": 1536,
  "1.5K": 2048,
  "3K": 3072,
  "2K": 2048,
  "4K": 3840,
};

export function sizeFromRatio(resolution: ImageResolution, ratio: ImageRatio) {
  const [rw, rh] = ratio.split(":").map(Number);
  const long = LONG_EDGE[resolution];
  if (rw >= rh) {
    return `${snap16(long)}x${snap16((long * rh) / rw)}`;
  }
  return `${snap16((long * rw) / rh)}x${snap16(long)}`;
}

const seedreamSizes = {
  "1K": ["1424x800","800x1424","1152x864","864x1152","1248x832","832x1248","1568x672","1024x1024"],
  "1.5K": ["2048x1152","1152x2048","1792x1344","1344x1792","1872x1248","1248x1872","2352x1008","1536x1536"],
  "2K": ["2816x1584","1584x2816","2368x1776","1776x2368","2496x1664","1664x2496","3136x1344","2048x2048"],
};
function sizeRow(values: string[]) {
  return Object.fromEntries(IMAGE_RATIOS.map((ratio,i)=>[ratio,values[i]])) as Record<ImageRatio,string>;
}
const extraSizes = {
  "1.5K":sizeRow(seedreamSizes["1.5K"]),
  "3K":sizeRow(IMAGE_RATIOS.map(ratio=>sizeFromRatio("3K",ratio))),
};
export function fixedSeedreamTier(id:string) {
  return /seedream[-_.]5[-.]5[-_](1\.5|1|2|3|4)k$/i.exec(id)?.[1]?.concat("K") as ImageResolution|undefined;
}
export function isMjImagine(id:string){
  return /(?:^|\/)mj-imagine$/i.test(id);
}

export const GEMINI_SIZE_TABLE: Record<ImageResolution, Record<ImageRatio, string>> = {
  ...extraSizes,
  "1K": {
    "21:9": "1584x672",
    "16:9": "1376x768",
    "3:2": "1264x848",
    "4:3": "1200x896",
    "1:1": "1024x1024",
    "3:4": "896x1200",
    "2:3": "848x1264",
    "9:16": "768x1376",
  },
  "2K": {
    "21:9": "3168x1344",
    "16:9": "2752x1536",
    "3:2": "2528x1696",
    "4:3": "2400x1792",
    "1:1": "2048x2048",
    "3:4": "1792x2400",
    "2:3": "1696x2528",
    "9:16": "1536x2752",
  },
  "4K": {
    "21:9": "6336x2688",
    "16:9": "5504x3072",
    "3:2": "5056x3392",
    "4:3": "4800x3584",
    "1:1": "4096x4096",
    "3:4": "3584x4800",
    "2:3": "3392x5056",
    "9:16": "3072x5504",
  },
};

export const SIZE_TABLE: Record<ImageResolution, Record<ImageRatio, string>> = {
  ...extraSizes,
  "1K": {
    "21:9": "1440x624",
    "16:9": "1792x1024",
    "3:2": "1536x1024",
    "4:3": "1536x1152",
    "1:1": "1024x1024",
    "3:4": "1152x1536",
    "2:3": "1024x1536",
    "9:16": "1024x1792",
  },
  "2K": {
    "21:9": "2048x896",
    "16:9": "2048x1152",
    "3:2": "2048x1360",
    "4:3": "2048x1536",
    "1:1": "2048x2048",
    "3:4": "1536x2048",
    "2:3": "1360x2048",
    "9:16": "1152x2048",
  },
  "4K": {
    "21:9": "3840x1664",
    "16:9": "3840x2160",
    "3:2": "3360x2240",
    "4:3": "3200x2400",
    "1:1": "2880x2880",
    "3:4": "2400x3200",
    "2:3": "2240x3360",
    "9:16": "2160x3840",
  },
};

const FULL_RES: ImageResolution[] = ["1K", "2K", "4K"];
const LOW_ONLY: ImageQuality[] = ["low"];
const ALL_QUALITY: ImageQuality[] = ["low", "medium", "high"];

export const IMAGE_MODEL_SPECS: ImageModelSpec[] = [
  {
    id: "gpt-image-2",
    name: "gpt-image-2",
    resolutions: ["1K"],
    qualities: ALL_QUALITY,
  },
  {
    id: "gpt-image-2-max",
    name: "gpt-image-2-max",
    resolutions: FULL_RES,
    qualities: ALL_QUALITY,
  },
  {
    id: "gemini-3-pro-image",
    name: "Nano Banana Pro",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "gemini-3.1-flash-image",
    name: "Nano Banana 2",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "gemini-3.1-flash-lite-image",
    name: "Nano Banana 2 Lite",
    resolutions: ["1K"],
    qualities: [],
  },
  {
    id: "grok-imagine-image-quality",
    name: "Grok Imagine Quality",
    resolutions: ["1K"],
    qualities: [],
  },
  {
    id: "banana-pro",
    name: "纳米香蕉 Pro",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "banana-2",
    name: "纳米香蕉 2",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "tt-image-2.5",
    name: "GPT Image 2.5",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "tt-image-2.5-token",
    name: "GPT Image 2.5 官转",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "tt-image-2",
    name: "GPT Image 2",
    resolutions: FULL_RES,
    qualities: [],
  },
  {
    id: "tt-image-2-token",
    name: "GPT Image 2 官转",
    resolutions: FULL_RES,
    qualities: [],
  },
];

export type ImageCount = 1 | 2 | 3 | 4;

export const IMAGE_COUNTS: ImageCount[] = [1, 2, 3, 4];

export type ImageGenParams = {
  model: string;
  channel: string;
  resolution: ImageResolution;
  ratio: ImageRatio;
  quality: ImageQuality;
  count: ImageCount;
};

export const DEFAULT_IMAGE_PARAMS: ImageGenParams = {
  model: "banana-pro",
  channel: "manju",
  resolution: "1K",
  ratio: "1:1",
  quality: "low",
  count: 1,
};

export function isGeminiImageModel(id: string) {
  return /gemini|(^|[-_])imagen|nano[-_\s]?banana/i.test(id);
}

export function isGptImageModel(id: string) {
  return /gpt-image/i.test(id);
}

export function isGrokImageModel(id: string) {
  return /grok[-_]?imagine|grok.*image/i.test(id);
}

/** 旧数据没有记录渠道，按漫剧猫处理。 */
export function legacyImageChannel() {
  return "manju";
}

const GPT_RATIO_SIZE: Record<ImageRatio, string> = {
  "21:9": "1792x768",
  "16:9": "1792x1024",
  "3:2": "1536x1024",
  "4:3": "1536x1152",
  "1:1": "1024x1024",
  "3:4": "1152x1536",
  "2:3": "1024x1536",
  "9:16": "1024x1792",
};

const GPT_RATIO_FALLBACK: Record<ImageRatio, string> = {
  "21:9": "1792x1024",
  "16:9": "1536x864",
  "3:2": "1536x1024",
  "4:3": "1536x1024",
  "1:1": "1024x1024",
  "3:4": "1024x1536",
  "2:3": "1024x1536",
  "9:16": "864x1536",
};

function normalizeImageRatio(ratio?: string): ImageRatio {
  return IMAGE_RATIOS.includes(ratio as ImageRatio) ? (ratio as ImageRatio) : "1:1";
}

export function gptCompatibleSize(ratio?: string, size?: string) {
  const key = normalizeImageRatio(ratio);
  const preferred = GPT_RATIO_SIZE[key];
  const fallback = GPT_RATIO_FALLBACK[key];
  const incoming = (size || "").toLowerCase();
  if (incoming === preferred || incoming === fallback) return incoming;
  return preferred;
}

export function gptFallbackSize(ratio?: string) {
  return GPT_RATIO_FALLBACK[normalizeImageRatio(ratio)];
}

export function isHiddenImageModel(id: string) {
  const key = id.toLowerCase().replace(/_/g, "-");
  return (
    /gemini-2\.5-flash-image/.test(key) ||
    /gpt-image-2-flash/.test(key) ||
    /gpt-image-2-pro/.test(key) ||
    /gpt-image-2\.5/.test(key) ||
    /^grok-imagine-image$/.test(key)
  );
}

export function canonicalImageModel(id: string) {
  if (/gpt-image-2-max/i.test(id)) return "gpt-image-2-max";
  if (/gpt-image-2-pro/i.test(id)) return "gpt-image-2-max";
  if (isGptImageModel(id) && isHiddenImageModel(id)) return "gpt-image-2";
  if (/^grok-imagine-image$/i.test(id.replace(/_/g, "-"))) return "grok-imagine-image-quality";
  return id;
}

export function displayImageModelName(id: string) {
  const key = id.toLowerCase().replace(/_/g, "-");
  if (/gemini-3(?:\.\d+)?-pro-image|nano-banana-pro/.test(key)) return "Nano Banana Pro";
  if (/gemini-3\.1-flash-lite-image|nano-banana-2-lite/.test(key)) return "Nano Banana 2 Lite";
  if (/gemini-3\.1-flash-image|nano-banana-2/.test(key)) return "Nano Banana 2";
  if (key === "banana-pro") return "纳米香蕉 Pro";
  if (key === "banana-2") return "纳米香蕉 2";
  if (key === "tt-image-2.5") return "GPT Image 2.5";
  if (key === "tt-image-2.5-token") return "GPT Image 2.5 官转";
  if (key === "tt-image-2") return "GPT Image 2";
  if (key === "tt-image-2-token") return "GPT Image 2 官转";
  if (/grok-imagine/.test(key)) return "Grok Imagine Quality";
  return id;
}

export function specForModel(id: string): ImageModelSpec {
  const exact = IMAGE_MODEL_SPECS.find((item) => item.id === id);
  if (exact) return exact;
  const key = id.toLowerCase();
  if (isGrokImageModel(id)) {
    return {
      id,
      name: displayImageModelName(id),
      resolutions: ["1K"],
      qualities: [],
    };
  }
  if (isGeminiImageModel(id)) {
    const name = displayImageModelName(id);
    if (/flash-lite-image/.test(key)) {
      return { id, name, resolutions: ["1K"], qualities: [] };
    }
    return { id, name, resolutions: FULL_RES, qualities: [] };
  }
  if (isMjImagine(id)) return {id,name:id,resolutions:["1K"],qualities:[],maxReferences:0};
  if (/seedream[-_.]5[-.]5/.test(key)) {
    const tier=fixedSeedreamTier(id);
    return {id,name:id,resolutions:tier?[tier]:["1K","1.5K","2K"],qualities:[],maxReferences:10};
  }
  if (key.includes("seedream")) {
    let resolutions: ImageResolution[] = FULL_RES;
    if (/seedream-4[-.]5/.test(key)) resolutions = ["2K", "4K"];
    else if (/seedream-[5-9]/.test(key)) resolutions = ["1K", "2K"];
    return { id, name: id, resolutions, qualities: [] };
  }
  if (/kling/.test(key)) return { id, name: id, resolutions: ["1K", "2K"], qualities: [] };
  if (/^wanx?\d/.test(key)) return { id, name: id, resolutions: ["1K"], qualities: [] };
  if (key.includes("pro") || key.includes("max")) {
    return { id, name: id, resolutions: FULL_RES, qualities: ALL_QUALITY };
  }
  if (key.includes("2.5") || key.includes("flash") || key.includes("sunburst") || key.includes("flare")) {
    return { id, name: id, resolutions: ["1K"], qualities: LOW_ONLY };
  }
  return { id, name: id, resolutions: ["1K"], qualities: ALL_QUALITY };
}

export function buildImageUpstreamBody(params: {
  model: string;
  prompt: string;
  n?: number;
  size?: string;
  quality?: string;
  ratio?: string;
  resolution?: string;
}) {
  const n = Math.min(4, Math.max(1, Math.round(Number(params.n) || 1)));
  const model = params.model || "gpt-image-2";
  const prompt = params.prompt;

  if (isGeminiImageModel(model)) {
    const resolution = (params.resolution as ImageResolution) || "1K";
    const ratio = (params.ratio as ImageRatio) || "1:1";
    const pixels = params.size || GEMINI_SIZE_TABLE[resolution]?.[ratio] || "1024x1024";
    const imageConfig = {
      imageSize: resolution,
      aspectRatio: ratio,
    };
    return {
      model,
      prompt,
      n,
      size: pixels,
      image_size: resolution,
      aspect_ratio: ratio,
      imageConfig,
      image_config: { image_size: resolution, aspect_ratio: ratio },
      extra_body: {
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          imageConfig,
        },
        google: {
          imageConfig,
          image_config: { image_size: resolution, aspect_ratio: ratio },
        },
        image_size: resolution,
      },
    };
  }

  const ratio = params.ratio || "1:1";
  return {
    model,
    prompt,
    n,
    size: params.size || gptCompatibleSize(ratio),
    quality: params.quality || "low",
    aspect_ratio: ratio,
    resolution: params.resolution,
    response_format: "url",
  };
}

function uniqueAttempts(
  items: Array<{ asyncMode: boolean; body: Record<string, unknown> }>,
) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function gptImageAttempts(params: {
  model: string;
  prompt: string;
  n?: number;
  size?: string;
  quality?: string;
  ratio?: string;
  resolution?: string;
}) {
  const requested =
    params.size ||
    SIZE_TABLE[(params.resolution as ImageResolution) || "1K"]?.[normalizeImageRatio(params.ratio)] ||
    gptCompatibleSize(params.ratio);
  const compatible = gptCompatibleSize(params.ratio);
  const fallback = gptFallbackSize(params.ratio);
  const quality = params.quality || "low";
  const n = Math.min(4, Math.max(1, Math.round(Number(params.n) || 1)));
  const model = params.model || "gpt-image-2";
  const prompt = params.prompt;
  const ratio = params.ratio || "1:1";
  const resolution = params.resolution || "1K";
  return uniqueAttempts([
    {
      asyncMode: true,
      body: {
        model,
        prompt,
        n,
        size: requested,
        quality,
        aspect_ratio: ratio,
        resolution,
        response_format: "url",
      },
    },
    {
      asyncMode: false,
      body: { model, prompt, n, size: requested, quality, aspect_ratio: ratio, resolution },
    },
    {
      asyncMode: true,
      body: { model, prompt, n, size: compatible, quality, aspect_ratio: ratio, resolution },
    },
    {
      asyncMode: true,
      body: { model, prompt, n, size: fallback, aspect_ratio: ratio, resolution },
    },
  ]);
}

export function genericImageAttempts(params: {
  model: string;
  prompt: string;
  n?: number;
  size?: string;
  ratio?: string;
  resolution?: string;
}) {
  const size = params.size || "1024x1024";
  const n = Math.min(4, Math.max(1, Math.round(Number(params.n) || 1)));
  const model = params.model;
  const prompt = params.prompt;
  const ratio = params.ratio || "1:1";
  const resolution = params.resolution || "1K";
  return uniqueAttempts([
    {
      asyncMode: true,
      body: { model, prompt, n, size, aspect_ratio: ratio, resolution },
    },
    {
      asyncMode: false,
      body: { model, prompt, n, size, aspect_ratio: ratio, resolution },
    },
  ]);
}

const seedreamTable = {...SIZE_TABLE,"1K":sizeRow(seedreamSizes["1K"]),"2K":sizeRow(seedreamSizes["2K"])};
export function sizeTableForModel(model: string) {
  if (/seedream[-_.]5[-.]5/i.test(model)) return seedreamTable;
  return isGeminiImageModel(model) ? GEMINI_SIZE_TABLE : SIZE_TABLE;
}

export function sizeFromParams(params: ImageGenParams) {
  const table = sizeTableForModel(params.model);
  return (
    table[params.resolution]?.[params.ratio] ||
    SIZE_TABLE[params.resolution]?.[params.ratio] ||
    sizeFromRatio(params.resolution, params.ratio) ||
    "1024x1024"
  );
}

export function apiSizeFromParams(params: ImageGenParams) {
  return sizeFromParams(params);
}

export function outputSizeFromParams(params: ImageGenParams) {
  return sizeFromParams(params);
}

export function parseRatio(ratio?: string) {
  if (!ratio) return null;
  const [width, height] = ratio.split(":").map(Number);
  if (!width || !height) return null;
  return width / height;
}

export function previewMaxHeight(ratio?: string, actualSize?: string) {
  let value = parseRatio(ratio);
  if (actualSize) {
    const { width, height } = sizeParts(actualSize);
    if (width && height) value = width / height;
  }
  if (!value) return 360;
  const wide = 16 / 9;
  const tall = 9 / 16;
  const t = (value - tall) / (wide - tall);
  return Math.round(Math.min(450, Math.max(180, 450 + (280 - 450) * t)));
}

export function sizeParts(size: string) {
  const [width, height] = size.split("x").map(Number);
  return {
    width: Number.isFinite(width) ? width : 1024,
    height: Number.isFinite(height) ? height : 1024,
  };
}

export function clampImageCount(value: unknown): ImageCount {
  const n = Math.round(Number(value));
  if (n === 2 || n === 3 || n === 4) return n;
  return 1;
}

export function clampImageParams(params: Partial<ImageGenParams>): ImageGenParams {
  if (params.channel === "mee3") return clampImageParams({ ...params, channel: undefined, model: undefined });
  const model = params.model?.trim() || DEFAULT_IMAGE_PARAMS.model;
  const channel = params.channel?.trim() || legacyImageChannel();
  const spec = specForModel(model);
  const resolution =
    params.resolution && spec.resolutions.includes(params.resolution)
      ? params.resolution
      : spec.resolutions[0];
  const quality =
    params.quality && spec.qualities.includes(params.quality)
      ? params.quality
      : spec.qualities[0] || "low";
  return {
    model,
    channel,
    resolution,
    ratio: IMAGE_RATIOS.includes(params.ratio as ImageRatio) ? (params.ratio as ImageRatio) : "1:1",
    quality,
    count: clampImageCount(params.count),
  };
}
