import type { ApiProviderInfo } from "@canvas/types/api";

type ImageSelection = {
  resolution?: string;
  aspectRatio?: string;
};

const preferImageResolution = (resolutions: string[]) =>
  resolutions.find((resolution) => resolution === "2K") || resolutions[0];

export function getSupportedImageAspectRatiosForResolution(
  provider: Pick<
    ApiProviderInfo,
    "supportedImageAspectRatios" | "supportedImageResolutionAspectRatios"
  >,
  resolution?: string,
) {
  const aspectRatios = provider.supportedImageAspectRatios || [];
  const allowedValues = resolution
    ? provider.supportedImageResolutionAspectRatios?.[resolution]
    : undefined;

  if (!allowedValues?.length) return aspectRatios;

  const allowed = new Set(allowedValues);
  const constrainedAspectRatios = aspectRatios.filter((aspectRatio) =>
    allowed.has(aspectRatio.value),
  );

  return constrainedAspectRatios.length > 0
    ? constrainedAspectRatios
    : allowedValues.map((value) => ({ value, label: value }));
}

export function resolveImageGenerationSelection(
  provider: Pick<
    ApiProviderInfo,
    | "supportedImageResolutions"
    | "supportedImageAspectRatios"
    | "supportedImageResolutionAspectRatios"
  >,
  selection: ImageSelection,
): Required<ImageSelection> {
  const resolutions = provider.supportedImageResolutions || [];
  const resolution =
    resolutions.length > 0
      ? resolutions.includes(selection.resolution || "")
        ? selection.resolution || ""
        : preferImageResolution(resolutions)
      : "";

  const aspectRatios = getSupportedImageAspectRatiosForResolution(
    provider,
    resolution,
  );
  const aspectRatio = aspectRatios.some((item) => item.value === selection.aspectRatio)
    ? selection.aspectRatio || ""
    : aspectRatios[0]?.value || selection.aspectRatio || "";

  return { resolution, aspectRatio };
}
