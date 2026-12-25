import {
  DAWNLOAD_SEEDANCE_20_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_20_FAST_PROVIDER_ID,
  JIMENG_SEEDANCE_20_MINI_PROVIDER_ID,
  JIMENG_SEEDANCE_20_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  WHITECLOUD_SEEDANCE_20_PROVIDER_ID,
} from "@canvas/lib/flow/constants";

export type SeedanceChannelId = "ark" | "dawnload";

export { DAWNLOAD_SEEDANCE_20_PROVIDER_ID, DAWNLOAD_SEEDANCE_25_PROVIDER_ID };

const PROVIDER_SEEDANCE_CHANNEL: Record<string, SeedanceChannelId> = {
  [JIMENG_SEEDANCE_20_PROVIDER_ID]: "ark",
  [JIMENG_SEEDANCE_25_PROVIDER_ID]: "ark",
  [JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID]: "ark",
  [JIMENG_SEEDANCE_20_FAST_PROVIDER_ID]: "ark",
  [JIMENG_SEEDANCE_20_MINI_PROVIDER_ID]: "ark",
  [DAWNLOAD_SEEDANCE_20_PROVIDER_ID]: "dawnload",
  [DAWNLOAD_SEEDANCE_25_PROVIDER_ID]: "dawnload",
  [DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID]: "dawnload",
};

export function getSeedanceChannelForProvider(
  providerId: string,
): SeedanceChannelId | undefined {
  return PROVIDER_SEEDANCE_CHANNEL[providerId];
}

export function selectSeedanceAssetUri(
  result: { arkAssetUri?: string; dawnloadAssetUri?: string },
  providerId: string,
): string | undefined {
  const channel = getSeedanceChannelForProvider(providerId);
  if (channel === "ark") {
    return result.arkAssetUri;
  }
  if (channel === "dawnload") {
    return result.dawnloadAssetUri;
  }
  return undefined;
}

/** 各 Seedance 渠道合规 URI 映射表（OSS URL → asset://） */
export interface SeedanceAssetUriMaps {
  whiteCloudAssetUriMap: Record<string, string>;
  arkAssetUriMap: Record<string, string>;
  dawnloadAssetUriMap: Record<string, string>;
}

/**
 * 按 Provider 渠道将 OSS URL 替换为已认证的 asset:// URI；无映射时保留 OSS URL。
 * dawnload 渠道忽略 arkAssetUriMap，ark 渠道忽略 dawnloadAssetUriMap。
 */
export function resolveProviderMediaUrl(
  providerId: string,
  ossUrl: string,
  maps: SeedanceAssetUriMaps,
): string {
  if (providerId === WHITECLOUD_SEEDANCE_20_PROVIDER_ID) {
    return maps.whiteCloudAssetUriMap[ossUrl] ?? ossUrl;
  }
  const channel = getSeedanceChannelForProvider(providerId);
  if (channel === "ark") {
    return maps.arkAssetUriMap[ossUrl] ?? ossUrl;
  }
  if (channel === "dawnload") {
    return maps.dawnloadAssetUriMap[ossUrl] ?? ossUrl;
  }
  return ossUrl;
}

/** 批量替换媒体 URL（图片/视频/音频输入） */
export function applyProviderMediaUris(
  providerId: string,
  urls: string[],
  maps: SeedanceAssetUriMaps,
): string[] {
  return urls.map((url) => resolveProviderMediaUrl(providerId, url, maps));
}
