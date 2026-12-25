/**
 * 原画布的会话续期。TakeFlow 单机版没有登录会话，这些函数只保留调用方式。
 */

export function isAccessTokenExpired(_skewSeconds?: number): boolean {
  return false;
}

export async function refreshAccessToken(): Promise<string | null> {
  return null;
}

export async function ensureAccessTokenFresh(_skewSeconds?: number): Promise<string | null> {
  return null;
}

export function startAccessTokenRefreshScheduler(): () => void {
  return () => undefined;
}
