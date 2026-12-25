import type { AgentRun } from "@canvas/lib/api/agent/types";
import type { AgentRunUiStatus, RunStreamState } from "@canvas/lib/agent/run-stream-state";

export type CancelGuard = {
  conversationId: string | null;
  runId: string;
};

export type CancelApiRun = {
  id?: string;
  status?: string;
  conversationId?: string | null;
  [key: string]: unknown;
};

export type CancelLiveContext = {
  conversationId: string | null;
  activeRunId: string | null;
  /** UI status when the Cancel API / compensation response arrives. */
  runStatus: AgentRunUiStatus;
};

/**
 * Only while still `cancelling` may a late Cancel API / compensation mutate UI.
 * Terminal or other post-stop outcomes from SSE win the race.
 */
export function isCancelOutcomeMutable(runStatus: AgentRunUiStatus): boolean {
  return runStatus === "cancelling";
}

/**
 * Stop is allowed once the real run id exists and the UI is actively occupied
 * by a run (`running`) or waiting on client-side action results
 * (`awaiting_action_result`). Parameter interrupts use their own cancel path.
 */
export function canRequestStop(
  status: AgentRunUiStatus,
  activeRunId: string | null,
): boolean {
  return (
    Boolean(activeRunId) &&
    (status === "running" || status === "awaiting_action_result")
  );
}

export function isStaleCancelContext(
  guard: CancelGuard,
  current: Pick<CancelLiveContext, "conversationId" | "activeRunId">,
): boolean {
  if (guard.conversationId && current.conversationId !== guard.conversationId) {
    return true;
  }
  if (current.activeRunId !== guard.runId) {
    return true;
  }
  return false;
}

export function mapServerStatusToUi(
  status: string,
): AgentRunUiStatus | null {
  switch (status) {
    case "cancelled":
      return "cancelled";
    case "completed":
    case "partially_completed":
      return "completed";
    case "failed":
      return "failed";
    case "cancel_requested":
      return "cancelling";
    case "running":
    case "pending":
      return "running";
    case "awaiting_input":
      return "awaiting_input";
    case "awaiting_action_result":
      return "awaiting_action_result";
    default:
      return null;
  }
}

export type CancelApiApplyResult =
  | { ignored: true }
  | {
      ignored: false;
      nextStatus: AgentRunUiStatus;
      closeStream: boolean;
      scheduleCompensation: boolean;
      error: string | null;
    };

export type CancelCommitOutcome =
  | { applied: false; next: RunStreamState }
  | {
      applied: true;
      next: RunStreamState;
      closeStream: boolean;
      scheduleCompensation: boolean;
    };

/** Clear sticky proposed actions when a cancel reaches a terminal UI status. */
export function withClearedProposedActions(
  state: RunStreamState,
  nextStatus: AgentRunUiStatus,
): RunStreamState {
  if (
    nextStatus === "cancelled" ||
    nextStatus === "completed" ||
    nextStatus === "failed"
  ) {
    return { ...state, runStatus: nextStatus, proposedActions: [] };
  }
  return { ...state, runStatus: nextStatus };
}

/**
 * Apply Cancel API success body. Does not mutate; caller patches state.
 * - cancelled → terminal UI, may close SSE
 * - cancel_requested → keep cancelling, wait SSE / compensation
 * - other terminal → apply server truth
 * Ignores when conversation/run switched, or UI already left `cancelling`
 * (SSE won the race with cancelled/completed/failed/…).
 */
export function applyCancelApiSuccess(
  result: CancelApiRun,
  guard: CancelGuard,
  current: CancelLiveContext,
): CancelApiApplyResult {
  if (isStaleCancelContext(guard, current)) {
    return { ignored: true };
  }
  if (!isCancelOutcomeMutable(current.runStatus)) {
    return { ignored: true };
  }
  if (result.id && String(result.id) !== guard.runId) {
    return { ignored: true };
  }
  if (
    result.conversationId &&
    guard.conversationId &&
    String(result.conversationId) !== guard.conversationId
  ) {
    return { ignored: true };
  }

  const status = String(result.status ?? "");
  if (status === "cancelled") {
    return {
      ignored: false,
      nextStatus: "cancelled",
      closeStream: true,
      scheduleCompensation: false,
      error: null,
    };
  }
  if (status === "cancel_requested") {
    return {
      ignored: false,
      nextStatus: "cancelling",
      closeStream: false,
      scheduleCompensation: true,
      error: null,
    };
  }

  const mapped = mapServerStatusToUi(status);
  if (mapped === "completed" || mapped === "failed" || mapped === "cancelled") {
    return {
      ignored: false,
      nextStatus: mapped,
      closeStream: true,
      scheduleCompensation: false,
      error: null,
    };
  }

  // Unexpected non-terminal — stay cancelling and compensate.
  return {
    ignored: false,
    nextStatus: "cancelling",
    closeStream: false,
    scheduleCompensation: true,
    error: null,
  };
}

/**
 * Pure commit of Cancel API result into stream state.
 * Side effects (close SSE / schedule compensation) must use `applied` from this
 * return value — never re-read React state after setState.
 */
export function commitCancelApiToState(
  prev: RunStreamState,
  result: CancelApiRun,
  guard: CancelGuard,
): CancelCommitOutcome {
  const decision = applyCancelApiSuccess(result, guard, {
    conversationId: prev.conversationId,
    activeRunId: prev.activeRunId,
    runStatus: prev.runStatus,
  });
  if (decision.ignored) {
    return { applied: false, next: prev };
  }
  return {
    applied: true,
    next: {
      ...withClearedProposedActions(prev, decision.nextStatus),
      error: decision.error,
    },
    closeStream: decision.closeStream,
    scheduleCompensation: decision.scheduleCompensation,
  };
}

export type CancelFailureCommitOutcome =
  | { applied: false; next: RunStreamState }
  | { applied: true; next: RunStreamState };

export type CompensationApplyResult =
  | { ignored: true }
  | {
      ignored: false;
      nextStatus: AgentRunUiStatus;
      closeStream: boolean;
      keepWaiting: boolean;
    };

/** Apply a single GET /runs compensation probe while cancelling. */
export function applyCancelCompensation(
  run: Pick<AgentRun, "id" | "status" | "conversationId">,
  guard: CancelGuard,
  current: CancelLiveContext,
): CompensationApplyResult {
  if (isStaleCancelContext(guard, current)) {
    return { ignored: true };
  }
  if (!isCancelOutcomeMutable(current.runStatus)) {
    return { ignored: true };
  }
  if (String(run.id) !== guard.runId) {
    return { ignored: true };
  }
  if (
    guard.conversationId &&
    run.conversationId &&
    String(run.conversationId) !== guard.conversationId
  ) {
    return { ignored: true };
  }

  const status = String(run.status);
  if (status === "cancelled") {
    return {
      ignored: false,
      nextStatus: "cancelled",
      closeStream: true,
      keepWaiting: false,
    };
  }
  if (status === "cancel_requested") {
    return {
      ignored: false,
      nextStatus: "cancelling",
      closeStream: false,
      keepWaiting: true,
    };
  }

  const mapped = mapServerStatusToUi(status);
  if (mapped === "completed" || mapped === "failed" || mapped === "cancelled") {
    return {
      ignored: false,
      nextStatus: mapped,
      closeStream: true,
      keepWaiting: false,
    };
  }

  return {
    ignored: false,
    nextStatus: "cancelling",
    closeStream: false,
    keepWaiting: true,
  };
}

/** Limited compensation delays after cancel_requested (ms). */
export const CANCEL_COMPENSATION_DELAYS_MS = [1600, 4000] as const;

export function beginCancelling(state: RunStreamState): RunStreamState {
  return {
    ...state,
    runStatus: "cancelling",
    error: null,
  };
}

/**
 * Restore running after Cancel API failure only if still in `cancelling`.
 * If SSE already moved to a terminal / other status, leave state untouched
 * (no error overwrite, no rebound to running).
 */
export function restoreAfterCancelFailure(
  state: RunStreamState,
  previousStatus: AgentRunUiStatus,
  message: string,
): RunStreamState {
  if (!isCancelOutcomeMutable(state.runStatus)) {
    return state;
  }
  return {
    ...state,
    runStatus: previousStatus === "cancelling" ? "running" : previousStatus,
    error: message,
  };
}

/** Restore running only while still cancelling; otherwise leave state unchanged. */
export function commitCancelFailureToState(
  prev: RunStreamState,
  previousStatus: AgentRunUiStatus,
  message: string,
): CancelFailureCommitOutcome {
  if (!isCancelOutcomeMutable(prev.runStatus)) {
    return { applied: false, next: prev };
  }
  return {
    applied: true,
    next: restoreAfterCancelFailure(prev, previousStatus, message),
  };
}

export function stopButtonMode(
  status: AgentRunUiStatus,
  activeRunId: string | null,
): "hidden" | "starting" | "stop" | "stopping" {
  if (status === "cancelling") return "stopping";
  if (status === "running" && activeRunId) return "stop";
  if (status === "awaiting_action_result" && activeRunId) return "stop";
  if (status === "running" && !activeRunId) return "starting";
  return "hidden";
}
