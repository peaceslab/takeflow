/**
 * Merge pending Action list after a batch run.
 * - Remove succeeded actions (reported or queued for report)
 * - Keep failed / unknown / unexecuted trailing actions
 * - Retry UI requires server-confirmed retryAvailable + awaiting_action_result
 * - CANVAS_MISMATCH / CONFIRMATION_REQUIRED = pause
 */
import { isActionFailureRetryable } from "./classify-generate-error";
import type { ActionHandlerResult, FormalAction } from "./types";

export type BatchResultRow = {
  actionId: string;
  type: string;
  outcome: ActionHandlerResult;
  reported: boolean;
  queued?: boolean;
  retryAvailable?: boolean;
  runStatus?: string | null;
  actionStatus?: string | null;
};

export type BatchExecutionSummaryLike = {
  stoppedEarly: boolean;
  results: BatchResultRow[];
};

export type PendingActionUiStatus =
  | "pending"
  | "failed"
  | "paused"
  | "unknown"
  | "not_executed";

const PAUSE_CODES = new Set(["CANVAS_MISMATCH", "CONFIRMATION_REQUIRED"]);
const TERMINAL_RUN = new Set([
  "completed",
  "partially_completed",
  "failed",
  "cancelled",
  "superseded",
]);

export function mergePendingAfterBatch(
  pending: FormalAction[],
  summary: BatchExecutionSummaryLike,
): FormalAction[] {
  const byId = new Map(summary.results.map((r) => [r.actionId, r]));
  const next: FormalAction[] = [];

  for (const action of pending) {
    const r = byId.get(action.actionId);
    if (!r) {
      next.push({
        ...action,
        forceNewAttempt: false,
        uiStatus: "not_executed",
        lastError: null,
        retryable: undefined,
        retryAvailable: false,
      });
      continue;
    }

    const code = r.outcome.error?.code ?? "";
    if (PAUSE_CODES.has(code) || r.outcome.status === "deferred") {
      next.push({
        ...action,
        forceNewAttempt: false,
        clientExecutionId: action.clientExecutionId,
        executionAttemptKey: action.executionAttemptKey,
        uiStatus: "paused",
        lastError: r.outcome.error ?? null,
        retryable: false,
        retryAvailable: false,
        lastRunStatus: r.runStatus ?? action.lastRunStatus,
      });
      continue;
    }

    if (r.outcome.status === "succeeded") {
      continue;
    }

    if (r.outcome.status === "unknown") {
      next.push({
        ...action,
        forceNewAttempt: false,
        clientExecutionId: action.clientExecutionId,
        executionAttemptKey: action.executionAttemptKey,
        uiStatus: "unknown",
        lastError: r.outcome.error ?? null,
        retryable: false,
        retryAvailable: false,
        lastRunStatus: r.runStatus ?? action.lastRunStatus,
      });
      continue;
    }

    const localRetryable =
      typeof r.outcome.error?.retryable === "boolean"
        ? r.outcome.error.retryable
        : isActionFailureRetryable(r.outcome.error);
    const runStatus = r.runStatus ?? action.lastRunStatus ?? null;
    const serverRetry =
      Boolean(r.retryAvailable) &&
      runStatus === "awaiting_action_result" &&
      !TERMINAL_RUN.has(String(runStatus));

    next.push({
      ...action,
      forceNewAttempt: false,
      clientExecutionId: action.clientExecutionId,
      executionAttemptKey: action.executionAttemptKey,
      uiStatus: "failed",
      lastError: r.outcome.error
        ? { ...r.outcome.error, retryable: localRetryable }
        : { retryable: localRetryable },
      retryable: localRetryable,
      retryAvailable: serverRetry,
      lastRunStatus: runStatus,
    });
  }

  return next;
}

/** Actions eligible for "继续执行" — does not include failed / unknown / expired. */
export function actionsForContinue(pending: FormalAction[]): FormalAction[] {
  return pending.filter((a) => {
    const s = a.uiStatus;
    if (s === "failed" || s === "unknown") return false;
    if (a.expiresAt && new Date(a.expiresAt).getTime() <= Date.now()) return false;
    return true;
  });
}

/** Build a single Action for explicit user retry of a determined failure. */
export function actionForRetry(action: FormalAction): FormalAction | null {
  if (!isPendingActionRetryable(action)) return null;
  return {
    ...action,
    forceNewAttempt: true,
    uiStatus: "pending",
    lastError: null,
  };
}

const PENDING_STATUS_ZH: Record<string, string> = {
  "actionStatus.failed": "失败",
  "actionStatus.paused": "已暂停",
  "actionStatus.unknown": "结果未知 · 请查询结果",
  "actionStatus.notExecuted": "未执行",
  "actionStatus.pending": "待执行 · 可继续",
};

export function pendingActionStatusLabelKey(status: PendingActionUiStatus | undefined): string {
  switch (status) {
    case "failed":
      return "actionStatus.failed";
    case "paused":
      return "actionStatus.paused";
    case "unknown":
      return "actionStatus.unknown";
    case "not_executed":
      return "actionStatus.notExecuted";
    default:
      return "actionStatus.pending";
  }
}

/** Chinese fallback kept for callers that do not have a translator. */
export function pendingActionStatusLabel(status: PendingActionUiStatus | undefined): string {
  return PENDING_STATUS_ZH[pendingActionStatusLabelKey(status)] ?? "待执行 · 可继续";
}

/** UI retry only when Agent confirmed retryAvailable and Run still awaiting. */
export function isPendingActionRetryable(action: FormalAction): boolean {
  if (action.uiStatus !== "failed") return false;
  if (action.retryAvailable !== true) return false;
  if (action.expiresAt && new Date(action.expiresAt).getTime() <= Date.now()) return false;
  if (action.lastRunStatus && TERMINAL_RUN.has(action.lastRunStatus)) return false;
  if (action.lastRunStatus && action.lastRunStatus !== "awaiting_action_result") {
    return false;
  }
  return true;
}

/**
 * Drop sticky-panel noise that should not survive across turns:
 * - non-retryable failures (already shown as a run failure bubble)
 * - actions belonging to a previous run once a newer run is active
 */
export function pruneStalePendingActions(
  pending: FormalAction[],
  opts?: { activeRunId?: string | null },
): FormalAction[] {
  const activeRunId = opts?.activeRunId;
  return pending.filter((a) => {
    if (activeRunId && a.runId && a.runId !== activeRunId) return false;
    if (a.uiStatus === "failed" && !isPendingActionRetryable(a)) return false;
    return true;
  });
}

/** mergePendingAfterBatch + pruneStalePendingActions for UI state writes. */
export function commitPendingAfterBatch(
  pending: FormalAction[],
  summary: BatchExecutionSummaryLike,
  opts?: { activeRunId?: string | null },
): FormalAction[] {
  return pruneStalePendingActions(mergePendingAfterBatch(pending, summary), opts);
}
