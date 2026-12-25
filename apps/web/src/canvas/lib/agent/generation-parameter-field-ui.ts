import type { GenerationParameterDefinition } from "@canvas/lib/api/agent/types";

export type AllowedValueOption = {
  value: string | number;
  label: string;
};

const PARAMETER_NAME_KEYS: Record<string, string> = {
  aspectRatio: "params.aspectRatio",
  aspect_ratio: "params.aspectRatio",
  ratio: "params.aspectRatio",
  video_ratio: "params.aspectRatio",
  resolution: "params.resolution",
  duration: "params.duration",
  durationSeconds: "params.duration",
  video_duration: "params.duration",
  hasSound: "params.sound",
  quality: "params.quality",
};

/** Known parameter keys → agentUi message key. Unknown keys keep the server label. */
export function staticParameterNameKey(fieldKey: string): string | null {
  return PARAMETER_NAME_KEYS[fieldKey] ?? null;
}

export function isRatioLikeValue(value: string): boolean {
  return /^\d+:\d+$/.test(value.trim());
}

export function isAspectRatioParameterField(field: GenerationParameterDefinition): boolean {
  // `ratio` must not match as a bare substring: `duration` contains it.
  if (/aspect|(^|[^a-z])ratio|比例|宽高比/i.test(field.key)) return true;
  if (/比例|宽高比/.test(field.label)) return true;

  const allowed = field.allowedValues ?? [];
  if (allowed.length === 0) return false;

  const ratioLikeCount = allowed.filter((item) =>
    isRatioLikeValue(String(item.value)),
  ).length;
  return ratioLikeCount >= 2 || ratioLikeCount === allowed.length;
}

export function isDurationParameterField(field: GenerationParameterDefinition): boolean {
  if (isAspectRatioParameterField(field)) return false;
  if (/duration|时长/i.test(field.key)) return true;
  return /时长/.test(field.label);
}

export function isSegmentedEnumField(field: GenerationParameterDefinition): boolean {
  if (isAspectRatioParameterField(field)) return false;
  if (isDurationParameterField(field)) return false;
  const allowed = field.allowedValues ?? [];
  return allowed.length >= 2 && allowed.length <= 5;
}

export function splitAspectRatioOptions(allowed: AllowedValueOption[]): {
  common: AllowedValueOption[];
  more: AllowedValueOption[];
  other: AllowedValueOption[];
} {
  const ratioItems = allowed.filter((item) => isRatioLikeValue(String(item.value)));
  const other = allowed.filter((item) => !isRatioLikeValue(String(item.value)));

  const commonSize = Math.min(4, ratioItems.length);
  return {
    common: ratioItems.slice(0, commonSize),
    more: ratioItems.slice(commonSize),
    other,
  };
}

export function findAllowedLabel(
  allowed: AllowedValueOption[],
  value: string | number | undefined,
): string {
  if (value === undefined) return "请选择";
  const found = allowed.find((item) => String(item.value) === String(value));
  return found?.label ?? String(value);
}

export function isQualityParameterField(field: GenerationParameterDefinition): boolean {
  if (/quality|画质|质量/i.test(field.key)) return true;
  return /画质|质量/.test(field.label);
}

export function visibleGenerationParameterFields(
  fields: GenerationParameterDefinition[],
): GenerationParameterDefinition[] {
  return fields.filter((field) => !isQualityParameterField(field));
}

export function aspectRatioOrientationHint(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/adaptive|自适应/i.test(trimmed)) return "自适应";
  if (!isRatioLikeValue(trimmed)) return null;

  const parts = trimmed.split(":");
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  if (!width || !height) return null;
  if (width === height) return "方形画面";
  if (width > height) return "横向画面";
  return "竖向画面";
}
