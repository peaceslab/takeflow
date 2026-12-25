/**
 * Persist per-attempt clientExecutionId / executionIdempotencyKey.
 * Same attempt → reuse keys for report + network replay.
 * New user retry of a determined failure → new keys.
 */
import { resolveAgentClientUserId } from "./generation-facts";

export type ExecutionAttemptRecord = {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
  actionIdempotencyKey: string;
  attemptId: string;
  clientExecutionId: string;
  executionIdempotencyKey: string;
  /** open = in progress / awaiting report; closed = terminal for this attempt */
  phase: "open" | "closed";
  lastStatus?: "succeeded" | "failed" | "unknown" | "cancelled";
  updatedAt: string;
};

const STORAGE_KEY = "takeflow:agent-execution-attempts:v1";

function storage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
    if (typeof window !== "undefined") return window.localStorage;
  } catch {
    /* ignore */
  }
  return null;
}

function loadAll(): Record<string, ExecutionAttemptRecord> {
  const s = storage();
  if (!s) return {};
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ExecutionAttemptRecord>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveAll(map: Record<string, ExecutionAttemptRecord>) {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

function scopeKey(input: {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
}): string {
  return `${input.userId}:${input.runId}:${input.actionId}:${input.canvasId}`;
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `att-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Resolve keys for an Action execution attempt.
 * - forceNewAttempt: user explicitly retries a determined failure
 * - otherwise reuse open attempt (refresh / report replay)
 */
export function resolveExecutionAttempt(input: {
  userId?: string | null;
  runId: string;
  actionId: string;
  canvasId: string;
  actionIdempotencyKey: string;
  forceNewAttempt?: boolean;
}): ExecutionAttemptRecord {
  const userId = input.userId ?? resolveAgentClientUserId() ?? "unknown";
  const key = scopeKey({
    userId,
    runId: input.runId,
    actionId: input.actionId,
    canvasId: input.canvasId,
  });
  const map = loadAll();
  const existing = map[key];

  // unknown must never start a new business attempt (including forceNewAttempt).
  if (existing?.lastStatus === "unknown") {
    return existing;
  }

  if (
    existing &&
    !input.forceNewAttempt &&
    (existing.phase === "open" ||
      // Refresh after side effect / report replay: reuse keys
      existing.lastStatus === "succeeded")
  ) {
    return existing;
  }

  // Closed determined failure without explicit retry → reuse keys only for report replay,
  // do not open a new attempt for accidental re-entry.
  if (existing && existing.phase === "closed" && existing.lastStatus === "failed" && !input.forceNewAttempt) {
    return existing;
  }

  // First attempt, or explicit retry of a determined failure.
  const attemptId = newId();
  const record: ExecutionAttemptRecord = {
    userId,
    runId: input.runId,
    actionId: input.actionId,
    canvasId: input.canvasId,
    actionIdempotencyKey: input.actionIdempotencyKey,
    attemptId,
    clientExecutionId: `client-exec-${input.actionId}-${attemptId}`,
    executionIdempotencyKey: `exec:${input.actionId}:${attemptId}`,
    phase: "open",
    updatedAt: new Date().toISOString(),
  };
  map[key] = record;
  saveAll(map);
  return record;
}

export function markExecutionAttemptStatus(
  input: {
    userId?: string | null;
    runId: string;
    actionId: string;
    canvasId: string;
  },
  status: "succeeded" | "failed" | "unknown" | "cancelled",
  opts?: { close?: boolean },
): void {
  const userId = input.userId ?? resolveAgentClientUserId() ?? "unknown";
  const key = scopeKey({ ...input, userId });
  const map = loadAll();
  const existing = map[key];
  if (!existing) return;
  map[key] = {
    ...existing,
    lastStatus: status,
    phase: opts?.close === false ? "open" : status === "unknown" ? "open" : "closed",
    updatedAt: new Date().toISOString(),
  };
  // unknown stays open so refresh reuses keys and does not create a new attempt
  if (status === "unknown") {
    map[key].phase = "open";
  }
  saveAll(map);
}

export function getOpenExecutionAttempt(input: {
  userId?: string | null;
  runId: string;
  actionId: string;
  canvasId: string;
}): ExecutionAttemptRecord | null {
  const userId = input.userId ?? resolveAgentClientUserId() ?? "unknown";
  const key = scopeKey({ ...input, userId });
  return loadAll()[key] ?? null;
}
