/** 本地开源版不按付费解锁拦截模型。 */
export function isPaymentUnlockGatedProviderBlocked(
  _providerId: string,
  _unlockedByPayment: boolean | undefined,
): boolean {
  return false;
}
