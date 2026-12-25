import { INPUT_IMAGES_MAX } from "@canvas/constants/generation.constants";

/** 比平台默认 10 张更宽的图生图参考图上限。 */
export const IMAGE_REFERENCE_MAX_BY_PROVIDER: Record<string, number> = {
  "runninghub-nanobanana-2.1": 14,
  "runninghub-image-2.6-sunburst-official": 16,
  "runninghub-image-2.6-flare-official": 16,
  "runninghub-image-2.5-sunburst-official": 16,
  "runninghub-image-2.5-flare-official": 16,
};

type ImageModeLimit = {
  value: string;
  maxImages?: number;
};

export function resolveImageReferenceMax(provider?: {
  id?: string;
  supportedImageModes?: ImageModeLimit[] | null;
} | null): number {
  const declared = provider?.supportedImageModes?.find(
    (mode) => mode.value === "image-to-image",
  )?.maxImages;
  if (typeof declared === "number" && declared >= 1) return declared;
  if (provider?.id && IMAGE_REFERENCE_MAX_BY_PROVIDER[provider.id]) {
    return IMAGE_REFERENCE_MAX_BY_PROVIDER[provider.id];
  }
  return INPUT_IMAGES_MAX;
}

export function resolveImageReferenceMaxByProviderId(providerId?: string | null): number {
  if (providerId && IMAGE_REFERENCE_MAX_BY_PROVIDER[providerId]) {
    return IMAGE_REFERENCE_MAX_BY_PROVIDER[providerId];
  }
  return INPUT_IMAGES_MAX;
}
