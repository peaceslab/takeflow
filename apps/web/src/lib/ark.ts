export const ARK_DEFAULT_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3";

/** 方舟接口都挂在 /api/v3 下；漫剧猫这类中转只填域名，官方地址自带 /api/v3。 */
export function arkRoot(baseUrl?: string) {
  const trimmed = (baseUrl || ARK_DEFAULT_BASE_URL).trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  return /\/api\/v3$/.test(trimmed) ? trimmed : `${trimmed}/api/v3`;
}
