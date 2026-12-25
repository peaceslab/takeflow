/**
 * 原画布的登录令牌。TakeFlow 单机版没有登录，这些函数只保留调用方式。
 */

export function getAccessToken(): string | null {
  return null;
}

export function getRefreshToken(): string | null {
  return null;
}

export function saveTokens(_accessToken: string, _refreshToken: string): void {}

export function clearTokens(): void {}

export const __internalSupabaseTokenEventName = "takeflow:canvas-token-updated";
