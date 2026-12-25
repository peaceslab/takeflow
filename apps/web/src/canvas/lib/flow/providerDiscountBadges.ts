/**
 * 节点模型选择：促销折扣 / 状态角标配置。
 * 总开关关闭后，下拉与选中态均不展示角标。
 */
import {
  DAWNLOAD_SEEDANCE_20_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_20_FAST_PROVIDER_ID,
  JIMENG_SEEDANCE_20_MINI_PROVIDER_ID,
} from "@canvas/lib/flow/constants";

export const ALIYUN_GPT_IMAGE_2_PROVIDER_ID = "aliyun-gpt-image-2";
export const ALIYUN_GPT_IMAGE_2_PRO_PROVIDER_ID = "aliyun-gpt-image-2-pro";
export const ALIYUN_NANOBANANA_PRO_PROVIDER_ID = "aliyun-nanobanana-pro";

/** HappyHorse 1.1（与后端 happyhorse.provider id 一致） */
export const HAPPYHORSE_PROVIDER_ID = "happyhorse";

/** 总开关：下线全部促销角标时改为 false */
export const PROVIDER_DISCOUNT_BADGE_ENABLED = true;

export type ProviderDiscountBadgeConfig = {
  /** 展示文案，如「8折」「5折」「Beta」 */
  label: string;
};

/**
 * providerId → 角标。删掉某一项即可单独下线该模型角标。
 */
export const PROVIDER_DISCOUNT_BADGES: Readonly<
  Record<string, ProviderDiscountBadgeConfig>
> = {
  [DAWNLOAD_SEEDANCE_20_PROVIDER_ID]: { label: "8折" },
  [DAWNLOAD_SEEDANCE_25_PROVIDER_ID]: { label: "8折" },
  [DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID]: { label: "8折" },
  [JIMENG_SEEDANCE_20_FAST_PROVIDER_ID]: { label: "8折" },
  [JIMENG_SEEDANCE_20_MINI_PROVIDER_ID]: { label: "5折" },
  [HAPPYHORSE_PROVIDER_ID]: { label: "5折" },
  [ALIYUN_GPT_IMAGE_2_PROVIDER_ID]: { label: "Beta" },
  [ALIYUN_GPT_IMAGE_2_PRO_PROVIDER_ID]: { label: "Beta" },
  [ALIYUN_NANOBANANA_PRO_PROVIDER_ID]: { label: "Beta" },
};

export function getProviderDiscountBadge(
  providerId: string | null | undefined,
): ProviderDiscountBadgeConfig | null {
  if (!PROVIDER_DISCOUNT_BADGE_ENABLED || !providerId) return null;
  return PROVIDER_DISCOUNT_BADGES[providerId] ?? null;
}
