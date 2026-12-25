/**
 * When to show the pending-action card (继续执行 / 取消).
 * Auto mode with a live action.proposed stream must not ask the user to confirm.
 * After generation batch confirm (图一), live propose also skips the second card (图二).
 */
export function shouldShowPendingActionControls(input: {
  executionMode?: string | null;
  liveActionProposeCount: number;
  canvasMismatch: boolean;
  pending: Array<{ uiStatus?: string | null }>;
  /** User already confirmed the batch prompt card this turn. */
  generationBatchAlreadyConfirmed?: boolean;
}): boolean {
  if (!input.pending.length) return false;
  if (input.canvasMismatch) return true;
  const needsAttention = input.pending.some(
    (a) =>
      a.uiStatus === "failed" ||
      a.uiStatus === "paused" ||
      a.uiStatus === "unknown",
  );
  if (needsAttention) return true;
  // One confirm is enough: batch card already approved + live propose this session.
  if (input.generationBatchAlreadyConfirmed && input.liveActionProposeCount > 0) {
    return false;
  }
  if (input.executionMode === "manual") return true;
  // Page refresh / history restore: no live propose this session.
  if (!input.liveActionProposeCount) return true;
  return false;
}
