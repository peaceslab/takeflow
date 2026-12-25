export const SUNBURST_OFFICIAL_PROVIDER_ID = "runninghub-image-2.5-sunburst-official";
export const FLARE_OFFICIAL_PROVIDER_ID = "runninghub-image-2.5-flare-official";
export const SUNBURST_26_OFFICIAL_PROVIDER_ID = "runninghub-image-2.6-sunburst-official";
export const FLARE_26_OFFICIAL_PROVIDER_ID = "runninghub-image-2.6-flare-official";

const OFFICIAL_TOKEN_IMAGE_PROVIDER_IDS = new Set<string>([
  SUNBURST_OFFICIAL_PROVIDER_ID,
  FLARE_OFFICIAL_PROVIDER_ID,
  SUNBURST_26_OFFICIAL_PROVIDER_ID,
  FLARE_26_OFFICIAL_PROVIDER_ID,
]);

export function isOfficialTokenImageProvider(providerId: string | undefined): boolean {
  return !!providerId && OFFICIAL_TOKEN_IMAGE_PROVIDER_IDS.has(providerId);
}

export const SUNBURST_OFFICIAL_CREDITS_TITLE =
  "先按当前分辨率、画质和张数的上限冻结积分，完成后按实际 token 用量退回差额";
