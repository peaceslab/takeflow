/**
 * Authoritative Create Run send result — callers must use this return contract,
 * not React UI state after await.
 */

export type CreateRunSendOutcome = "success" | "outcome_unknown" | "definite_failure";

export type CreateRunSendResult = {
  outcome: CreateRunSendOutcome;
  blockedMessage?: string | null;
};

export function createRunSendResult(
  outcome: CreateRunSendOutcome,
  blockedMessage?: string | null,
): CreateRunSendResult {
  if (blockedMessage != null && blockedMessage !== "") {
    return { outcome, blockedMessage };
  }
  return { outcome };
}

export function isCreateRunSendSuccess(result: CreateRunSendResult): boolean {
  return result.outcome === "success";
}

/** Synchronous send-attempt flag — set inside sendMessage before outcome_unknown commits. */
export type CreateRunSendAttemptTracker = {
  enteredOutcomeUnknown: boolean;
};

export function markSendAttemptEnteredOutcomeUnknown(
  tracker: CreateRunSendAttemptTracker,
): void {
  tracker.enteredOutcomeUnknown = true;
}

/** A send that threw rather than returning a structured outcome. */
export type CreateRunSendResolution = CreateRunSendOutcome | "exception";

export type ComposerSendEffects = {
  /** Drop the frozen batch's nodes / attachments / skill from the draft. */
  releaseBatch: boolean;
  /** Put the message body back in the input. */
  restoreBody: boolean;
  /** Keep the persisted cleanup record so the same frozen payload can be retried. */
  keepCleanupRecord: boolean;
};

/**
 * What the composer owes the user once a Create Run attempt settles.
 *
 * The decisive input is whether the server accepted the request, not whether execution
 * finished. An accepted Run has consumed the frozen batch: nothing that happens
 * afterwards — stream drop, run failure, generation failure — may resurrect the
 * submitted references or the body, and no pending submission may be re-armed.
 * Only an attempt that never reached acceptance can hand the content back.
 */
export function composerEffectsForSendResolution(input: {
  accepted: boolean;
  resolution: CreateRunSendResolution;
  /** Whether this attempt already committed an outcome_unknown pending submission. */
  enteredOutcomeUnknown?: boolean;
}): ComposerSendEffects {
  if (input.accepted || input.resolution === "success") {
    return { releaseBatch: true, restoreBody: false, keepCleanupRecord: false };
  }
  const retryable =
    input.resolution === "outcome_unknown" ||
    (input.resolution === "exception" && Boolean(input.enteredOutcomeUnknown));
  return { releaseBatch: false, restoreBody: true, keepCleanupRecord: retryable };
}
