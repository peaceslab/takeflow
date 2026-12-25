import { getActionHandler, isActionTypeSupported } from "./registry";
import { enqueueActionResultReport } from "./result-queue";
import {
  clearGenerationFact,
  markGenerationFactReported,
  resolveAgentClientUserId,
} from "./generation-facts";
import {
  getOpenExecutionAttempt,
  markExecutionAttemptStatus,
  resolveExecutionAttempt,
} from "./execution-attempts";
import { isActionFailureRetryable } from "./classify-generate-error";
import type {
  ActionExecutionContext,
  ActionHandlerResult,
  FormalAction,
} from "./types";
import { ACTION_SCHEMA_VERSION } from "./types";
import type { ActionResultResponse } from "@canvas/lib/api/agent/types";

import "./handlers/create-node";
import "./handlers/update-node-content";
import "./handlers/generate-image";
import "./handlers/generate-video";
import "./handlers/add-artifact-to-canvas";

export type ReportActionResult = (
  runId: string,
  actionId: string,
  body: {
    schemaVersion: "1.0";
    clientExecutionId: string;
    executionIdempotencyKey: string;
    status: "succeeded" | "failed" | "unknown" | "cancelled";
    result?: ActionHandlerResult["result"];
    error?: ActionHandlerResult["error"];
    completedAt?: string;
  },
) => Promise<{
  retryAvailable?: boolean;
  actionStatus?: string | null;
  runStatus?: string | null;
  messages?: ActionResultResponse["messages"];
} | unknown>;

export type BatchExecutionSummary = {
  stoppedEarly: boolean;
  results: Array<{
    actionId: string;
    type: string;
    outcome: ActionHandlerResult;
    /** true if POST succeeded; false if queued / deferred / not reported */
    reported: boolean;
    queued: boolean;
    /** Server-confirmed retry eligibility (Action Result response). */
    retryAvailable?: boolean;
    runStatus?: string | null;
    actionStatus?: string | null;
    messages?: ActionResultResponse["messages"];
  }>;
};

const NO_REPORT_CODES = new Set(["CANVAS_MISMATCH", "CONFIRMATION_REQUIRED"]);

function validateAction(action: FormalAction): ActionHandlerResult | null {
  const version = action.schemaVersion || ACTION_SCHEMA_VERSION;
  if (version !== ACTION_SCHEMA_VERSION) {
    return {
      status: "failed",
      error: {
        code: "unsupported_schema",
        message: `不支持的 Action Schema 版本: ${version}`,
        retryable: false,
      },
    };
  }
  if (!isActionTypeSupported(String(action.type), version)) {
    return {
      status: "failed",
      error: {
        code: "unsupported_action",
        message: `不支持的 Action 类型: ${action.type}`,
        retryable: false,
      },
    };
  }
  const raw = JSON.stringify(action.payload ?? {});
  if (raw.length > 100_000) {
    return {
      status: "failed",
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Action payload 过大",
        retryable: false,
      },
    };
  }
  return null;
}

function bindAttemptKeys(
  action: FormalAction,
  ctx: ActionExecutionContext,
): FormalAction {
  const canvasId = action.canvasId ?? ctx.getCurrentCanvasId();
  const attempt = resolveExecutionAttempt({
    userId: ctx.userId,
    runId: action.runId,
    actionId: action.actionId,
    canvasId,
    actionIdempotencyKey: action.idempotencyKey,
    forceNewAttempt: Boolean(action.forceNewAttempt),
  });
  return {
    ...action,
    clientExecutionId: attempt.clientExecutionId,
    executionAttemptKey: attempt.executionIdempotencyKey,
    forceNewAttempt: false,
  };
}

/**
 * Execute actions sequentially. Stop after first failure / pause.
 * Does not auto-retry the batch. Reports each result; queues on network failure.
 */
export async function executeActionBatch(
  actions: FormalAction[],
  ctx: ActionExecutionContext,
  report: ReportActionResult,
  opts?: { skipConfirmationGate?: boolean },
): Promise<BatchExecutionSummary> {
  const results: BatchExecutionSummary["results"] = [];
  let stoppedEarly = false;

  for (const rawAction of actions) {
    if (ctx.signal?.aborted || !ctx.isRunActive()) {
      stoppedEarly = true;
      break;
    }
    if (rawAction.canvasId && rawAction.canvasId !== ctx.getCurrentCanvasId()) {
      results.push({
        actionId: rawAction.actionId,
        type: String(rawAction.type),
        outcome: {
          status: "deferred",
          error: {
            code: "CANVAS_MISMATCH",
            message: "画布已切换，暂停执行",
            retryable: false,
          },
          deferReport: true,
        },
        reported: false,
        queued: false,
      });
      stoppedEarly = true;
      break;
    }

    if (
      !opts?.skipConfirmationGate &&
      rawAction.requiresConfirmation &&
      ctx.executionMode === "manual"
    ) {
      results.push({
        actionId: rawAction.actionId,
        type: String(rawAction.type),
        outcome: {
          status: "deferred",
          error: {
            code: "CONFIRMATION_REQUIRED",
            message: "需要用户确认后执行",
            retryable: false,
          },
          deferReport: true,
        },
        reported: false,
        queued: false,
      });
      stoppedEarly = true;
      break;
    }

    const canvasId = rawAction.canvasId ?? ctx.getCurrentCanvasId();
    const prior = getOpenExecutionAttempt({
      userId: ctx.userId,
      runId: rawAction.runId,
      actionId: rawAction.actionId,
      canvasId,
    });

    // unknown: never open a new business attempt (even if UI sets forceNewAttempt).
    if (prior?.lastStatus === "unknown") {
      results.push({
        actionId: rawAction.actionId,
        type: String(rawAction.type),
        outcome: {
          status: "unknown",
          error: {
            code: "RESULT_UNKNOWN",
            message: "结果未知：请查询结果，勿直接重复执行业务操作",
            retryable: false,
          },
          deferReport: true,
        },
        reported: false,
        queued: false,
      });
      stoppedEarly = true;
      break;
    }

    // Determined failure requires explicit forceNewAttempt to start a new attempt.
    if (
      prior?.phase === "closed" &&
      prior.lastStatus === "failed" &&
      !rawAction.forceNewAttempt
    ) {
      results.push({
        actionId: rawAction.actionId,
        type: String(rawAction.type),
        outcome: {
          status: "failed",
          error: {
            code: "RETRY_REQUIRED",
            message: "请点击重试以开始新的执行尝试",
            retryable: true,
          },
          deferReport: true,
        },
        reported: false,
        queued: false,
      });
      stoppedEarly = true;
      break;
    }

    if (rawAction.forceNewAttempt) {
      const userId = ctx.userId ?? resolveAgentClientUserId();
      if (userId) {
        clearGenerationFact({
          userId,
          runId: rawAction.runId,
          actionId: rawAction.actionId,
          canvasId,
          idempotencyKey: rawAction.idempotencyKey,
        });
      }
    }

    const action = bindAttemptKeys(rawAction, ctx);

    const invalid = validateAction(action);
    if (invalid) {
      const reportOut = await safeReport(report, action, invalid, ctx);
      results.push({
        actionId: action.actionId,
        type: String(action.type),
        outcome: withRetryableFlag(invalid),
        reported: reportOut.reported,
        queued: reportOut.queued,
        retryAvailable: reportOut.retryAvailable,
        runStatus: reportOut.runStatus,
        actionStatus: reportOut.actionStatus,
        messages: reportOut.messages,
      });
      stoppedEarly = true;
      break;
    }

    const handler = getActionHandler(String(action.type), ACTION_SCHEMA_VERSION)!;
    const outcome = withRetryableFlag(await handler.execute(action, ctx));
    const reportOut = await safeReport(report, action, outcome, ctx);
    results.push({
      actionId: action.actionId,
      type: String(action.type),
      outcome,
      reported: reportOut.reported,
      queued: reportOut.queued,
      retryAvailable: reportOut.retryAvailable,
      runStatus: reportOut.runStatus,
      actionStatus: reportOut.actionStatus,
      messages: reportOut.messages,
    });

    // Generation siblings must all report so Loop settlement can finish; other
    // action types still stop the batch on first failure.
    const isGeneration =
      String(action.type) === "generate_image" ||
      String(action.type) === "generate_video";
    if (
      !isGeneration &&
      (outcome.status === "failed" ||
        outcome.status === "cancelled" ||
        outcome.status === "deferred" ||
        outcome.status === "unknown")
    ) {
      stoppedEarly = true;
      break;
    }
  }

  return { stoppedEarly, results };
}

function withRetryableFlag(outcome: ActionHandlerResult): ActionHandlerResult {
  if (outcome.status !== "failed" || !outcome.error) return outcome;
  const retryable =
    typeof outcome.error.retryable === "boolean"
      ? outcome.error.retryable
      : isActionFailureRetryable(outcome.error);
  return {
    ...outcome,
    error: { ...outcome.error, retryable },
  };
}

async function safeReport(
  report: ReportActionResult,
  action: FormalAction,
  outcome: ActionHandlerResult,
  ctx: ActionExecutionContext,
): Promise<{
  reported: boolean;
  queued: boolean;
  retryAvailable?: boolean;
  runStatus?: string | null;
  actionStatus?: string | null;
  messages?: ActionResultResponse["messages"];
}> {
  if (outcome.deferReport) return { reported: false, queued: false };
  if (outcome.error?.code && NO_REPORT_CODES.has(outcome.error.code)) {
    return { reported: false, queued: false };
  }
  if (outcome.status === "deferred") {
    return { reported: false, queued: false };
  }

  const status =
    outcome.status === "succeeded"
      ? ("succeeded" as const)
      : outcome.status === "cancelled"
        ? ("cancelled" as const)
        : outcome.status === "unknown"
          ? ("unknown" as const)
          : ("failed" as const);

  const canvasId = action.canvasId ?? ctx.getCurrentCanvasId();
  const clientExecutionId =
    action.clientExecutionId ?? `client-exec-${action.actionId}-legacy`;
  const executionIdempotencyKey =
    action.executionAttemptKey ?? `exec:${action.idempotencyKey}`;

  const body = {
    schemaVersion: "1.0" as const,
    clientExecutionId,
    executionIdempotencyKey,
    status,
    result: outcome.result ?? null,
    error: outcome.error ?? null,
    completedAt: new Date().toISOString(),
  };

  try {
    const resp = await report(action.runId, action.actionId, body);
    markExecutionAttemptStatus(
      {
        userId: ctx.userId,
        runId: action.runId,
        actionId: action.actionId,
        canvasId,
      },
      status,
    );
    if (status === "succeeded" && outcome.result?.externalTaskId) {
      const userId = ctx.userId ?? resolveAgentClientUserId();
      if (userId && action.canvasId) {
        markGenerationFactReported({
          userId,
          runId: action.runId,
          actionId: action.actionId,
          canvasId: action.canvasId,
          idempotencyKey: action.idempotencyKey,
        });
      }
    }
    const meta =
      resp && typeof resp === "object"
        ? (resp as {
            retryAvailable?: boolean;
            runStatus?: string | null;
            actionStatus?: string | null;
            messages?: ActionResultResponse["messages"];
          })
        : {};
    return {
      reported: true,
      queued: false,
      retryAvailable: Boolean(meta.retryAvailable),
      runStatus: meta.runStatus ?? null,
      actionStatus: meta.actionStatus ?? null,
      messages: Array.isArray(meta.messages) ? meta.messages : undefined,
    };
  } catch {
    enqueueActionResultReport({
      runId: action.runId,
      actionId: action.actionId,
      userId: ctx.userId ?? resolveAgentClientUserId() ?? "unknown",
      conversationId: ctx.conversationId,
      body,
    });
    // Keep attempt open so flush reuses the same keys.
    markExecutionAttemptStatus(
      {
        userId: ctx.userId,
        runId: action.runId,
        actionId: action.actionId,
        canvasId,
      },
      status,
      { close: false },
    );
    return { reported: false, queued: true };
  }
}

export {
  isActionTypeSupported,
  getActionHandler,
  listRegisteredActionTypes,
} from "./registry";
export { ACTION_SCHEMA_VERSION } from "./types";
export type * from "./types";
export {
  enqueueActionResultReport,
  flushActionResultQueue,
  listQueuedActionResults,
} from "./result-queue";
export {
  mergePendingAfterBatch,
  commitPendingAfterBatch,
  pruneStalePendingActions,
  pendingActionStatusLabel,
  pendingActionStatusLabelKey,
  actionsForContinue,
  actionForRetry,
  isPendingActionRetryable,
} from "./batch-merge";
export { mergePendingFromServerSnapshot, formalActionFromServerSummary } from "./pending-from-run";
export {
  getGenerationFact,
  saveGenerationFact,
  markGenerationFactReported,
  resolveAgentClientUserId,
} from "./generation-facts";
export {
  enqueueArtifactResultReport,
  flushArtifactResultQueue,
  listQueuedArtifactResults,
  isArtifactResultQueued,
  isArtifactResultInFlight,
  isArtifactResultSyncBlocked,
  isRetryableArtifactResultError,
  listArtifactResultSyncErrors,
  clearArtifactResultSyncError,
  saveArtifactResultSyncError,
  submitOrReconcileArtifactResult,
  coordinateArtifactResultSubmit,
  applyArtifactResultOutcome,
  reconcileQueuedArtifactAgainstAuthority,
  artifactResultQueueItemId,
} from "./artifact-result-queue";
export type { ArtifactResultSyncError } from "./artifact-result-queue";
export {
  resolveExecutionAttempt,
  markExecutionAttemptStatus,
  getOpenExecutionAttempt,
} from "./execution-attempts";
export {
  classifyGenerateImageError,
  isActionFailureRetryable,
} from "./classify-generate-error";
