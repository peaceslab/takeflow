/**
 * Build FormalAction pending list from GET /runs/{id} action summaries.
 * Server fields win over localStorage for retryAvailable / status / errors.
 */
import type { FormalAction } from "./types";

export type ServerActionSummary = {
  actionId: string;
  type: string;
  status?: string;
  requiresConfirmation?: boolean;
  canvasId?: string | null;
  idempotencyKey?: string | null;
  expiresAt?: string | null;
  payloadSummary?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  retryAvailable?: boolean;
  latestExecutionStatus?: string | null;
  latestExecutionId?: string | null;
  latestAttemptNo?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
};

function isExpired(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  const t = new Date(expiresAt).getTime();
  return !Number.isNaN(t) && t <= Date.now();
}

/** Map one server Action summary into FormalAction for the pending UI. */
export function formalActionFromServerSummary(
  a: ServerActionSummary,
  input: { runId: string; canvasIdFallback: string; runStatus: string },
): FormalAction | null {
  const status = String(a.status ?? "pending_execution");
  if (status === "succeeded" || status === "cancelled") return null;

  const expired = isExpired(a.expiresAt);
  const retryAvailable =
    Boolean(a.retryAvailable) &&
    !expired &&
    input.runStatus === "awaiting_action_result";

  let uiStatus: FormalAction["uiStatus"] = "pending";
  if (status === "unknown" || a.latestExecutionStatus === "unknown") {
    uiStatus = "unknown";
  } else if (retryAvailable || (status === "failed" && !retryAvailable)) {
    uiStatus = "failed";
  } else if (
    status === "pending_execution" &&
    a.latestExecutionStatus === "failed"
  ) {
    // Server kept Action pending but client should show failure + optional retry.
    uiStatus = "failed";
  } else if (status === "expired" || expired) {
    uiStatus = "failed";
  }

  return {
    schemaVersion: "1.0",
    actionId: String(a.actionId),
    runId: input.runId,
    type: String(a.type),
    canvasId: a.canvasId ?? input.canvasIdFallback,
    idempotencyKey: a.idempotencyKey ?? `action:${a.actionId}`,
    requiresConfirmation: Boolean(a.requiresConfirmation),
    payload: (a.payloadSummary as Record<string, unknown>) ?? a.payload ?? {},
    status,
    uiStatus,
    lastError:
      a.errorCode || a.errorMessage
        ? {
            code: a.errorCode ?? undefined,
            message: a.errorMessage ?? undefined,
            retryable: retryAvailable,
          }
        : uiStatus === "unknown"
          ? {
              code: "RESULT_UNKNOWN",
              message: "结果未知：请查询结果，勿直接重复执行",
              retryable: false,
            }
          : null,
    retryable: retryAvailable,
    retryAvailable,
    lastRunStatus: input.runStatus,
    expiresAt: a.expiresAt ?? null,
    latestExecutionId: a.latestExecutionId ?? null,
    latestAttemptNo: a.latestAttemptNo ?? null,
    latestExecutionStatus: a.latestExecutionStatus ?? null,
  };
}

/**
 * Merge server snapshot over local pending list.
 * Keep local attempt keys only when still open / unsynced for the same action.
 */
export function mergePendingFromServerSnapshot(
  local: FormalAction[],
  serverActions: ServerActionSummary[],
  input: { runId: string; canvasIdFallback: string; runStatus: string },
): FormalAction[] {
  const localById = new Map(local.map((a) => [a.actionId, a]));
  const next: FormalAction[] = [];
  const seen = new Set<string>();
  for (const s of serverActions) {
    const actionId = String(s.actionId);
    if (seen.has(actionId)) continue;
    seen.add(actionId);
    const formal = formalActionFromServerSummary(s, input);
    if (!formal) continue;
    const prev = localById.get(formal.actionId);
    if (prev) {
      // Preserve unsynced local execution attempt keys for queue flush continuity.
      if (prev.clientExecutionId && prev.executionAttemptKey) {
        formal.clientExecutionId = prev.clientExecutionId;
        formal.executionAttemptKey = prev.executionAttemptKey;
      }
      // Prefer local payload when server summary stripped executable parameters.
      const localParams = prev.payload?.parameters;
      const serverParams = formal.payload?.parameters;
      if (
        localParams &&
        typeof localParams === "object" &&
        !Array.isArray(localParams) &&
        (serverParams === "[omitted]" || serverParams == null)
      ) {
        formal.payload = { ...formal.payload, parameters: localParams };
      }
    }
    next.push(formal);
  }
  return next;
}
