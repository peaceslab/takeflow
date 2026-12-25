import type { ReversePromptResult } from "@canvas/types/reversePrompt";

/** Parsed analysis fields without source image (matches server ReversePromptAnalysis). */
export type ReversePromptAnalysis = Omit<ReversePromptResult, "sourceImageUrl">;

const REQUIRED_STRING_KEYS = [
  "lensDescription",
  "motion",
  "compositionAngle",
  "cameraSpecs",
  "shotSize",
  "narrativeAtmosphere",
  "coreTone",
  "emotionalTone",
  "chinesePrompt",
  "chineseNegativePrompt",
  "englishPrompt",
  "englishNegativePrompt",
  "movieStyle",
  "chineseTonePrompt",
  "englishTonePrompt",
] as const;

/**
 * Parse reverse-prompt model output (raw JSON or ```json fenced).
 * Same validation rules as server `reverse-prompt-result.ts`.
 */
export function parseReversePromptResult(raw: string): ReversePromptAnalysis {
  let text = (raw || "").trim();
  text = text.replace(/^```(?:json)?\s*/im, "").replace(/```\s*$/im, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("结果解析失败");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("结果解析失败");
  }
  const obj = parsed as Record<string, unknown>;
  for (const key of REQUIRED_STRING_KEYS) {
    if (typeof obj[key] !== "string") {
      throw new Error(`结果解析失败: 缺少字段 ${key}`);
    }
  }
  if (!Array.isArray(obj.tags) || !Array.isArray(obj.colors)) {
    throw new Error("结果解析失败: tags/colors 必须为数组");
  }
  return {
    lensDescription: obj.lensDescription as string,
    motion: obj.motion as string,
    compositionAngle: obj.compositionAngle as string,
    cameraSpecs: obj.cameraSpecs as string,
    shotSize: obj.shotSize as string,
    narrativeAtmosphere: obj.narrativeAtmosphere as string,
    coreTone: obj.coreTone as string,
    emotionalTone: obj.emotionalTone as string,
    chinesePrompt: obj.chinesePrompt as string,
    chineseNegativePrompt: obj.chineseNegativePrompt as string,
    englishPrompt: obj.englishPrompt as string,
    englishNegativePrompt: obj.englishNegativePrompt as string,
    movieStyle: obj.movieStyle as string,
    tags: obj.tags.map(String),
    colors: obj.colors.map(String),
    chineseTonePrompt: obj.chineseTonePrompt as string,
    englishTonePrompt: obj.englishTonePrompt as string,
  };
}

/**
 * Normalize unknown payload (already-parsed object or JSON string) into
 * ReversePromptResult. Returns null on failure instead of throwing.
 */
export function normalizeReversePromptResult(
  data: unknown,
  sourceImageUrl = "",
): ReversePromptResult | null {
  try {
    let analysis: ReversePromptAnalysis;
    if (typeof data === "string") {
      analysis = parseReversePromptResult(data);
    } else if (data && typeof data === "object") {
      analysis = parseReversePromptResult(JSON.stringify(data));
    } else {
      return null;
    }
    const fromData =
      data &&
      typeof data === "object" &&
      typeof (data as Record<string, unknown>).sourceImageUrl === "string"
        ? ((data as Record<string, unknown>).sourceImageUrl as string)
        : undefined;
    return {
      ...analysis,
      sourceImageUrl: sourceImageUrl || fromData || "",
    };
  } catch {
    return null;
  }
}
