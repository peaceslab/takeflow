/**
 * Persist Artifact Result posts that failed due to transient errors.
 * Only re-reports results — never re-creates generation tasks.
 */
import { AgentApiError } from "@canvas/lib/api/agent/errors";
import {
  buildArtifactResultFlightKey,
  buildArtifactResultIdempotencyKey,
  isSameTerminalArtifactFacts,
} from "@canvas/lib/agent/artifact-result-key";

export type QueuedArtifactResult = {
  id: string;
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
  body: Record<string, unknown>;
  attempts: number;
  createdAt: number;
  nextAttemptAt: number;
  lastErrorStatus?: number | null;
  exhausted?: boolean;
};

export type ArtifactResultSyncError = {
  flightKey: string;
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
  message: string;
  status: number;
  code?: string | null;
  body: Record<string, unknown>;
  createdAt: number;
};

const STORAGE_KEY = "takeflow:agent-artifact-result-queue:v1";
const FATAL_STORAGE_KEY = "takeflow:agent-artifact-result-fatal:v1";
/** Five backoff delays — failure #1 uses 2s … failure #5 uses 60s; failure #6 exhausts. */
export const ARTIFACT_RESULT_BACKOFF_MS = [
  2_000, 5_000, 15_000, 30_000, 60_000,
] as const;

export type SubmitOrReconcileOutcome =
  | { kind: "success" }
  | { kind: "retryable"; error: unknown; status: number }
  | { kind: "fatal"; error: unknown; status: number; message: string };

const conversationFlushLocks = new Map<
  string,
  Promise<{ flushed: number; remaining: number; dropped: number }>
>();
/** Item-level single-flight: userId+conversationId+artifactId+generationTaskId */
const itemFlightLocks = new Map<string, Promise<SubmitOrReconcileOutcome>>();

function storage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
    if (typeof window !== "undefined") return window.localStorage;
  } catch {
    /* ignore */
  }
  return null;
}

function parseStatus(raw: unknown): "ready" | "failed" | "removed" | null {
  if (raw === "ready" || raw === "failed" || raw === "removed") return raw;
  return null;
}

function semanticIdentity(body: Record<string, unknown>): string {
  const status = String(body.status ?? "");
  const assetId =
    body.assetId == null || body.assetId === ""
      ? "none"
      : String(body.assetId);
  return `${status}:${assetId}`;
}

/** Always recompute flight key + stable resultIdempotencyKey; never keep legacy raw.id. */
export function normalizeQueueItem(
  raw: Partial<QueuedArtifactResult> & Record<string, unknown>,
): QueuedArtifactResult | null {
  if (!raw || typeof raw !== "object") return null;
  const artifactId = String(raw.artifactId ?? "").trim();
  const userId = String(raw.userId ?? "").trim();
  const conversationId = String(raw.conversationId ?? "").trim();
  if (!artifactId || !userId || !conversationId) return null;

  const bodyRaw =
    raw.body && typeof raw.body === "object"
      ? ({ ...(raw.body as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const generationTaskId = String(
    raw.generationTaskId ?? bodyRaw.generationTaskId ?? "",
  ).trim();
  if (!generationTaskId) return null;

  const status = parseStatus(bodyRaw.status);
  if (!status) return null;

  const assetId =
    bodyRaw.assetId == null || bodyRaw.assetId === ""
      ? null
      : String(bodyRaw.assetId);
  if (status === "ready" && !assetId) return null;

  const id = buildArtifactResultFlightKey({
    userId,
    conversationId,
    artifactId,
    generationTaskId,
  });

  const body: Record<string, unknown> = {
    ...bodyRaw,
    generationTaskId,
    status,
    resultIdempotencyKey: buildArtifactResultIdempotencyKey({
      artifactId,
      generationTaskId,
      status,
      assetId,
    }),
  };
  if (assetId) body.assetId = assetId;
  else delete body.assetId;

  return {
    id,
    userId,
    conversationId,
    artifactId,
    generationTaskId,
    body,
    attempts: typeof raw.attempts === "number" ? raw.attempts : 0,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    nextAttemptAt:
      typeof raw.nextAttemptAt === "number" ? raw.nextAttemptAt : Date.now(),
    lastErrorStatus:
      typeof raw.lastErrorStatus === "number" ? raw.lastErrorStatus : null,
    exhausted: Boolean(raw.exhausted),
  };
}

/**
 * Migrate legacy timestamp-keyed rows → one flight key per task.
 * Same status/asset (only sourceUpdatedAt differs) → keep one.
 * Conflicting status/asset under same flight key → drop all (authority decides next).
 */
export function migrateLegacyArtifactResultQueue(
  rawItems: unknown[],
): QueuedArtifactResult[] {
  const normalized: QueuedArtifactResult[] = [];
  for (const raw of rawItems) {
    const item = normalizeQueueItem(
      (raw && typeof raw === "object" ? raw : {}) as QueuedArtifactResult,
    );
    if (item && !item.exhausted) normalized.push(item);
  }

  const byFlight = new Map<string, QueuedArtifactResult[]>();
  for (const item of normalized) {
    const list = byFlight.get(item.id) ?? [];
    list.push(item);
    byFlight.set(item.id, list);
  }

  const deduped: QueuedArtifactResult[] = [];
  for (const [, group] of byFlight) {
    const identities = new Set(group.map((g) => semanticIdentity(g.body)));
    if (identities.size > 1) {
      // Conflicting legacy rows — do not submit; let Artifact/task poll decide.
      continue;
    }
    group.sort((a, b) => b.createdAt - a.createdAt);
    const winner = group[0]!;
    deduped.push({
      ...winner,
      attempts: Math.max(...group.map((g) => g.attempts)),
      createdAt: Math.min(...group.map((g) => g.createdAt)),
      nextAttemptAt: Math.min(...group.map((g) => g.nextAttemptAt)),
    });
  }

  return deduped.slice(0, 50);
}

function loadRaw(): unknown[] {
  const s = storage();
  if (!s) return [];
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function load(): QueuedArtifactResult[] {
  const migrated = migrateLegacyArtifactResultQueue(loadRaw());
  // Persist migration so subsequent reads / isArtifactResultQueued see flight keys.
  save(migrated);
  return migrated;
}

function save(items: QueuedArtifactResult[]) {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    /* ignore */
  }
}

function loadFatals(): ArtifactResultSyncError[] {
  const s = storage();
  if (!s) return [];
  try {
    const raw = s.getItem(FATAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ArtifactResultSyncError[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFatals(items: ArtifactResultSyncError[]) {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(FATAL_STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    /* ignore */
  }
}

export function artifactResultQueueItemId(input: {
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
}): string {
  return buildArtifactResultFlightKey(input);
}

export function isArtifactResultQueued(input: {
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
}): boolean {
  const id = artifactResultQueueItemId(input);
  return load().some((x) => x.id === id && !x.exhausted);
}

export function isArtifactResultInFlight(input: {
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
}): boolean {
  return itemFlightLocks.has(artifactResultQueueItemId(input));
}

export function isArtifactResultSyncBlocked(input: {
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
}): boolean {
  const id = artifactResultQueueItemId(input);
  return loadFatals().some(
    (x) =>
      x.flightKey === id &&
      x.userId === input.userId &&
      x.conversationId === input.conversationId,
  );
}

export function listArtifactResultSyncErrors(filter?: {
  userId?: string;
  conversationId?: string;
}): ArtifactResultSyncError[] {
  return loadFatals().filter((x) => {
    if (filter?.userId && x.userId !== filter.userId) return false;
    if (filter?.conversationId && x.conversationId !== filter.conversationId) {
      return false;
    }
    return true;
  });
}

export function saveArtifactResultSyncError(
  error: Omit<ArtifactResultSyncError, "createdAt"> & { createdAt?: number },
): void {
  const items = loadFatals().filter((x) => x.flightKey !== error.flightKey);
  items.push({
    ...error,
    createdAt: error.createdAt ?? Date.now(),
  });
  saveFatals(items);
}

export function clearArtifactResultSyncError(flightKey: string): void {
  saveFatals(loadFatals().filter((x) => x.flightKey !== flightKey));
}

export function enqueueArtifactResultReport(
  item: Omit<
    QueuedArtifactResult,
    "attempts" | "createdAt" | "id" | "nextAttemptAt" | "generationTaskId"
  > & {
    id?: string;
    generationTaskId?: string;
  },
): void {
  const generationTaskId = String(
    item.generationTaskId ?? item.body.generationTaskId ?? "",
  ).trim();
  if (!generationTaskId) return;

  const normalized = normalizeQueueItem({
    ...item,
    generationTaskId,
    body: item.body,
  });
  if (!normalized) return;

  clearArtifactResultSyncError(normalized.id);

  const items = load();
  if (items.some((x) => x.id === normalized.id)) return;
  items.push({
    ...normalized,
    attempts: 0,
    createdAt: Date.now(),
    nextAttemptAt: Date.now(),
    lastErrorStatus: null,
    exhausted: false,
  });
  save(items);
}

export function listQueuedArtifactResults(filter?: {
  userId?: string;
  conversationId?: string;
}): QueuedArtifactResult[] {
  return load().filter((x) => {
    if (x.exhausted) return false;
    if (filter?.userId && x.userId !== filter.userId) return false;
    if (filter?.conversationId && x.conversationId !== filter.conversationId) {
      return false;
    }
    return true;
  });
}

export function removeQueuedArtifactResult(id: string): void {
  save(load().filter((x) => x.id !== id));
}

export function isRetryableArtifactResultError(error: unknown): boolean {
  const status =
    error instanceof AgentApiError
      ? error.status
      : typeof (error as { status?: unknown })?.status === "number"
        ? Number((error as { status: number }).status)
        : 0;
  if (status === 0 || status === 408 || status === 429) return true;
  if (status >= 500) return true;
  return false;
}

export function isPermanentArtifactResultError(error: unknown): boolean {
  const status =
    error instanceof AgentApiError
      ? error.status
      : typeof (error as { status?: unknown })?.status === "number"
        ? Number((error as { status: number }).status)
        : -1;
  return (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 409 ||
    status === 422
  );
}

function backoffMs(failureIndexZeroBased: number): number {
  const idx = Math.min(
    Math.max(failureIndexZeroBased, 0),
    ARTIFACT_RESULT_BACKOFF_MS.length - 1,
  );
  return ARTIFACT_RESULT_BACKOFF_MS[idx]!;
}

export type ArtifactFlushReporter = (
  artifactId: string,
  body: Record<string, unknown>,
) => Promise<unknown>;

export type ArtifactAuthoritySnapshot = {
  status?: string | null;
  generationTaskId?: string | null;
  assetId?: string | null;
};

/** Must throw on failure — do not collapse errors to null. */
export type ArtifactAuthorityFetcher = (
  artifactId: string,
) => Promise<ArtifactAuthoritySnapshot>;

function errorStatus(error: unknown): number {
  if (error instanceof AgentApiError) return error.status;
  if (typeof (error as { status?: unknown })?.status === "number") {
    return Number((error as { status: number }).status);
  }
  return 0;
}

/**
 * Shared POST + 409 authority reconcile (no persistence / no flight lock).
 * 409 → GET Artifact:
 *   same facts → success
 *   different facts → fatal
 *   network/408/429/5xx → retryable
 *   401/403/404 → fatal
 */
export async function submitOrReconcileArtifactResult(input: {
  artifactId: string;
  body: Record<string, unknown>;
  post: ArtifactFlushReporter;
  fetchArtifact: ArtifactAuthorityFetcher;
}): Promise<SubmitOrReconcileOutcome> {
  try {
    await input.post(input.artifactId, input.body);
    return { kind: "success" };
  } catch (error) {
    const status = errorStatus(error);

    if (status === 409) {
      try {
        const artifact = await input.fetchArtifact(input.artifactId);
        const bodyStatus = String(input.body.status ?? "");
        const generationTaskId = String(input.body.generationTaskId ?? "");
        const assetId =
          input.body.assetId == null || input.body.assetId === ""
            ? null
            : String(input.body.assetId);
        if (
          isSameTerminalArtifactFacts(artifact, {
            status: bodyStatus,
            generationTaskId,
            assetId,
          })
        ) {
          return { kind: "success" };
        }
        return {
          kind: "fatal",
          error,
          status,
          message: "结果同步冲突，请刷新后重试",
        };
      } catch (authError) {
        const authStatus = errorStatus(authError);
        if (isRetryableArtifactResultError(authError)) {
          return { kind: "retryable", error: authError, status: authStatus };
        }
        return {
          kind: "fatal",
          error: authError,
          status: authStatus,
          message: "结果同步失败，请刷新或重试",
        };
      }
    }

    if (isRetryableArtifactResultError(error)) {
      return { kind: "retryable", error, status };
    }

    return {
      kind: "fatal",
      error,
      status,
      message: "结果同步失败，请刷新或重试",
    };
  }
}

/**
 * Persist outcome into the flight's own conversation slots (queue / fatal).
 * Call even if the React UI has navigated away to another conversation.
 */
export function applyArtifactResultOutcome(input: {
  flightKey: string;
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
  body: Record<string, unknown>;
  outcome: SubmitOrReconcileOutcome;
  queueContext?: { attempts: number; now: number };
}): void {
  const { flightKey, outcome } = input;

  if (outcome.kind === "success") {
    removeQueuedArtifactResult(flightKey);
    clearArtifactResultSyncError(flightKey);
    return;
  }

  if (outcome.kind === "fatal") {
    removeQueuedArtifactResult(flightKey);
    saveArtifactResultSyncError({
      flightKey,
      userId: input.userId,
      conversationId: input.conversationId,
      artifactId: input.artifactId,
      generationTaskId: input.generationTaskId,
      message: outcome.message,
      status: outcome.status,
      code:
        outcome.error instanceof AgentApiError
          ? String(outcome.error.code)
          : null,
      body: input.body,
    });
    return;
  }

  // retryable
  if (input.queueContext) {
    const attempts = input.queueContext.attempts + 1;
    if (attempts > ARTIFACT_RESULT_BACKOFF_MS.length) {
      removeQueuedArtifactResult(flightKey);
      saveArtifactResultSyncError({
        flightKey,
        userId: input.userId,
        conversationId: input.conversationId,
        artifactId: input.artifactId,
        generationTaskId: input.generationTaskId,
        message: "结果同步多次失败，请刷新或重试",
        status: outcome.status,
        body: input.body,
      });
      return;
    }
    const next = load().map((x) =>
      x.id === flightKey
        ? {
            ...x,
            attempts,
            lastErrorStatus: outcome.status,
            nextAttemptAt:
              input.queueContext!.now + backoffMs(attempts - 1),
          }
        : x,
    );
    save(next);
    return;
  }

  enqueueArtifactResultReport({
    userId: input.userId,
    conversationId: input.conversationId,
    artifactId: input.artifactId,
    generationTaskId: input.generationTaskId,
    body: input.body,
  });
}

/**
 * Formal coordinator for queue flush / direct poll / manual retry.
 * Item-level single-flight; owner persists to the flight's conversation slots.
 */
export async function coordinateArtifactResultSubmit(input: {
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
  body: Record<string, unknown>;
  post: ArtifactFlushReporter;
  fetchArtifact: ArtifactAuthorityFetcher;
  /** When flushing an existing queue row */
  queueContext?: { attempts: number; now?: number };
  /** Clear fatal before POST (manual retry) */
  clearFatalBeforeSubmit?: boolean;
}): Promise<SubmitOrReconcileOutcome> {
  const flightKey = buildArtifactResultFlightKey({
    userId: input.userId,
    conversationId: input.conversationId,
    artifactId: input.artifactId,
    generationTaskId: input.generationTaskId,
  });

  const existing = itemFlightLocks.get(flightKey);
  if (existing) return existing;

  let resolveRun!: (value: SubmitOrReconcileOutcome) => void;
  let rejectRun!: (reason: unknown) => void;
  const run = new Promise<SubmitOrReconcileOutcome>((resolve, reject) => {
    resolveRun = resolve;
    rejectRun = reject;
  });
  // Register synchronously before any await — critical for concurrent callers.
  itemFlightLocks.set(flightKey, run);

  void (async () => {
    try {
      if (input.clearFatalBeforeSubmit) {
        clearArtifactResultSyncError(flightKey);
      }
      const outcome = await submitOrReconcileArtifactResult({
        artifactId: input.artifactId,
        body: input.body,
        post: input.post,
        fetchArtifact: input.fetchArtifact,
      });
      applyArtifactResultOutcome({
        flightKey,
        userId: input.userId,
        conversationId: input.conversationId,
        artifactId: input.artifactId,
        generationTaskId: input.generationTaskId,
        body: input.body,
        outcome,
        queueContext: input.queueContext
          ? {
              attempts: input.queueContext.attempts,
              now: input.queueContext.now ?? Date.now(),
            }
          : undefined,
      });
      resolveRun(outcome);
    } catch (error) {
      rejectRun(error);
    } finally {
      if (itemFlightLocks.get(flightKey) === run) {
        itemFlightLocks.delete(flightKey);
      }
    }
  })();

  return run;
}

export type ArtifactFlushOptions = {
  now?: number;
  fetchArtifact?: ArtifactAuthorityFetcher;
  onSuccess?: (item: QueuedArtifactResult) => void | Promise<void>;
  onFatal?: (
    item: QueuedArtifactResult,
    error: unknown,
    message: string,
  ) => void | Promise<void>;
};

function conversationFlushScopeKey(filter?: {
  userId?: string;
  conversationId?: string;
}): string {
  return `${filter?.userId ?? "_"}:${filter?.conversationId ?? "_"}`;
}

async function flushArtifactResultQueueOnce(
  report: ArtifactFlushReporter,
  filter?: { userId?: string; conversationId?: string },
  options?: ArtifactFlushOptions,
): Promise<{ flushed: number; remaining: number; dropped: number }> {
  const now = options?.now ?? Date.now();
  const fetchArtifact =
    options?.fetchArtifact ??
    (async () => {
      throw new AgentApiError({
        code: "NETWORK_ERROR",
        message: "artifact authority fetcher missing",
        status: 0,
      });
    });
  const items = listQueuedArtifactResults(filter).filter(
    (x) => x.nextAttemptAt <= now,
  );
  let flushed = 0;
  let dropped = 0;

  for (const item of items) {
    const outcome = await coordinateArtifactResultSubmit({
      userId: item.userId,
      conversationId: item.conversationId,
      artifactId: item.artifactId,
      generationTaskId: item.generationTaskId,
      body: item.body,
      post: report,
      fetchArtifact,
      queueContext: { attempts: item.attempts, now },
    });

    if (outcome.kind === "success") {
      flushed += 1;
      await options?.onSuccess?.(item);
      continue;
    }

    if (outcome.kind === "fatal") {
      dropped += 1;
      await options?.onFatal?.(item, outcome.error, outcome.message);
    }
  }

  return {
    flushed,
    remaining: listQueuedArtifactResults(filter).length,
    dropped,
  };
}

/**
 * Conversation-scoped single-flight for flush batching.
 * Per-item POST coalescing is handled by coordinateArtifactResultSubmit.
 */
export async function flushArtifactResultQueue(
  report: ArtifactFlushReporter,
  filter?: { userId?: string; conversationId?: string },
  options?: ArtifactFlushOptions,
): Promise<{ flushed: number; remaining: number; dropped: number }> {
  const scopeKey = conversationFlushScopeKey(filter);
  const existing = conversationFlushLocks.get(scopeKey);
  if (existing) return existing;

  let resolveRun!: (value: {
    flushed: number;
    remaining: number;
    dropped: number;
  }) => void;
  let rejectRun!: (reason: unknown) => void;
  const run = new Promise<{
    flushed: number;
    remaining: number;
    dropped: number;
  }>((resolve, reject) => {
    resolveRun = resolve;
    rejectRun = reject;
  });
  conversationFlushLocks.set(scopeKey, run);

  void flushArtifactResultQueueOnce(report, filter, options)
    .then(resolveRun, rejectRun)
    .finally(() => {
      if (conversationFlushLocks.get(scopeKey) === run) {
        conversationFlushLocks.delete(scopeKey);
      }
    });

  return run;
}

export function reconcileQueuedArtifactAgainstAuthority(
  item: QueuedArtifactResult,
  artifact: {
    status?: string | null;
    generationTaskId?: string | null;
    assetId?: string | null;
  } | null,
): "resolved" | "drop" {
  if (!artifact) return "drop";
  const body = item.body;
  const status = String(body.status ?? "");
  const generationTaskId = String(
    body.generationTaskId ?? item.generationTaskId,
  );
  const assetId =
    body.assetId == null || body.assetId === ""
      ? null
      : String(body.assetId);
  if (
    isSameTerminalArtifactFacts(artifact, {
      status,
      generationTaskId,
      assetId,
    })
  ) {
    return "resolved";
  }
  return "drop";
}

/** Test helper — clear module locks between cases. */
export function resetArtifactResultQueueRuntimeForTests(): void {
  conversationFlushLocks.clear();
  itemFlightLocks.clear();
}
