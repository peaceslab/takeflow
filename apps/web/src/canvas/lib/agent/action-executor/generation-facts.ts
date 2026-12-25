/**
 * Persisted generation / node execution facts for refresh-safe idempotency.
 * Scoped by userId + runId + actionId + canvasId (+ idempotencyKey).
 */
export type GenerationFact = {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
  idempotencyKey: string;
  taskId: string | null;
  nodeId?: string | null;
  generationSnapshot?: Record<string, unknown> | null;
  /** node_created = canvas node saved before submit; submitted = API returned taskId; result_reported = Agent accepted Action Result; unknown = ambiguous */
  status: "node_created" | "submitted" | "result_reported" | "unknown";
  updatedAt: string;
};

const STORAGE_KEY = "takeflow:agent-generation-facts:v1";

function storage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
    if (typeof window !== "undefined") return window.localStorage;
  } catch {
    /* ignore */
  }
  return null;
}

function loadAll(): Record<string, GenerationFact> {
  const s = storage();
  if (!s) return {};
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, GenerationFact>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveAll(map: Record<string, GenerationFact>) {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore quota */
  }
}

export function generationFactKey(input: {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
  idempotencyKey: string;
}): string {
  return [
    input.userId,
    input.runId,
    input.actionId,
    input.canvasId,
    input.idempotencyKey,
  ].join(":");
}

export function getGenerationFact(input: {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
  idempotencyKey: string;
}): GenerationFact | null {
  const k = generationFactKey(input);
  return loadAll()[k] ?? null;
}

export function saveGenerationFact(fact: GenerationFact): void {
  const map = loadAll();
  map[generationFactKey(fact)] = fact;
  saveAll(map);
}

export function markGenerationFactReported(input: {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
  idempotencyKey: string;
}): void {
  const map = loadAll();
  const k = generationFactKey(input);
  const prev = map[k];
  if (!prev) return;
  map[k] = {
    ...prev,
    status: "result_reported",
    updatedAt: new Date().toISOString(),
  };
  saveAll(map);
}

export function clearGenerationFact(input: {
  userId: string;
  runId: string;
  actionId: string;
  canvasId: string;
  idempotencyKey: string;
}): void {
  const map = loadAll();
  delete map[generationFactKey(input)];
  saveAll(map);
}

/** Resolve current auth user id from localStorage (same pattern as flow realtime hooks). */
export function resolveAgentClientUserId(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    const user = JSON.parse(raw) as { id?: string };
    return typeof user.id === "string" && user.id ? user.id : null;
  } catch {
    return null;
  }
}
