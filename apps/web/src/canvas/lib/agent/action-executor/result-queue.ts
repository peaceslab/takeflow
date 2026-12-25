/**
 * Persist Action Result posts that failed due to network so they can be
 * retried without re-running business side effects.
 */
export type QueuedActionResult = {
  id: string;
  userId: string;
  conversationId?: string | null;
  runId: string;
  actionId: string;
  body: Record<string, unknown>;
  attempts: number;
  createdAt: number;
};

const STORAGE_KEY = "takeflow:agent-action-result-queue:v1";

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
    if (typeof window !== "undefined") return window.localStorage;
  } catch {
    /* ignore */
  }
  return null;
}

function load(): QueuedActionResult[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedActionResult[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function save(items: QueuedActionResult[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    /* ignore quota */
  }
}

export function enqueueActionResultReport(
  item: Omit<QueuedActionResult, "attempts" | "createdAt" | "id"> & { id?: string },
): void {
  const items = load();
  const id =
    item.id ??
    `${item.userId}:${item.runId}:${item.actionId}:${String(item.body.executionIdempotencyKey ?? "")}`;
  if (items.some((x) => x.id === id)) return;
  items.push({
    id,
    userId: item.userId,
    conversationId: item.conversationId ?? null,
    runId: item.runId,
    actionId: item.actionId,
    body: item.body,
    attempts: 0,
    createdAt: Date.now(),
  });
  save(items);
}

export function listQueuedActionResults(filter?: {
  userId?: string;
}): QueuedActionResult[] {
  return load().filter((x) => {
    if (filter?.userId && x.userId !== filter.userId) return false;
    return true;
  });
}

export function removeQueuedActionResult(id: string): void {
  save(load().filter((x) => x.id !== id));
}

export function bumpQueuedActionResultAttempt(id: string): void {
  const items = load().map((x) =>
    x.id === id ? { ...x, attempts: x.attempts + 1 } : x,
  );
  save(items);
}

export type FlushReporter = (
  runId: string,
  actionId: string,
  body: Record<string, unknown>,
) => Promise<unknown>;

export type FlushedActionResult = {
  item: QueuedActionResult;
  response: unknown;
};

/** Best-effort flush; successful posts are removed. Does not re-execute actions. */
export async function flushActionResultQueue(
  report: FlushReporter,
  filter?: { userId?: string },
): Promise<{
  flushed: number;
  remaining: number;
  results: FlushedActionResult[];
}> {
  const items = listQueuedActionResults(filter);
  let flushed = 0;
  const results: FlushedActionResult[] = [];
  for (const item of items) {
    try {
      const response = await report(item.runId, item.actionId, item.body);
      removeQueuedActionResult(item.id);
      flushed += 1;
      results.push({ item, response });
    } catch {
      bumpQueuedActionResultAttempt(item.id);
    }
  }
  return { flushed, remaining: listQueuedActionResults(filter).length, results };
}
