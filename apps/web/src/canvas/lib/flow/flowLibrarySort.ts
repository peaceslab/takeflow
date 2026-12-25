import type { FlowLibrarySortBy, FlowLibrarySortDir } from "@canvas/lib/api/flow";

export type { FlowLibrarySortBy, FlowLibrarySortDir };

export type FlowLibrarySort = {
  sortBy: FlowLibrarySortBy;
  sortDir: FlowLibrarySortDir;
};

/** 画布列表默认：按修改时间倒序 */
export const DEFAULT_FLOW_LIBRARY_SORT: FlowLibrarySort = {
  sortBy: "updated_at",
  sortDir: "desc",
};

const STORAGE_PREFIX = "flow-library-sort:v2:";

const listeners = new Set<() => void>();

let snapshotCache: {
  userId: string;
  raw: string | null;
  sort: FlowLibrarySort;
} | null = null;

export function flowLibrarySortStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function subscribeFlowLibrarySort(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  const onStorage = (event: StorageEvent) => {
    if (!event.key?.startsWith(STORAGE_PREFIX)) return;
    snapshotCache = null;
    onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function emitFlowLibrarySort(): void {
  listeners.forEach((listener) => listener());
}

/** 同一 userId + 同一存储内容返回同一对象，避免 useSyncExternalStore 反复渲染 */
export function getFlowLibrarySortSnapshot(
  userId: string | null | undefined,
): FlowLibrarySort {
  if (!userId || typeof window === "undefined") return DEFAULT_FLOW_LIBRARY_SORT;
  const raw = window.localStorage.getItem(flowLibrarySortStorageKey(userId));
  if (
    snapshotCache &&
    snapshotCache.userId === userId &&
    snapshotCache.raw === raw
  ) {
    return snapshotCache.sort;
  }
  const sort = parseFlowLibrarySort(raw);
  snapshotCache = { userId, raw, sort };
  return sort;
}

export function parseFlowLibrarySort(raw: string | null | undefined): FlowLibrarySort {
  if (!raw) return DEFAULT_FLOW_LIBRARY_SORT;
  try {
    const parsed = JSON.parse(raw) as Partial<FlowLibrarySort>;
    const sortBy: FlowLibrarySortBy =
      parsed.sortBy === "name" ||
      parsed.sortBy === "created_at" ||
      parsed.sortBy === "updated_at"
        ? parsed.sortBy
        : DEFAULT_FLOW_LIBRARY_SORT.sortBy;
    const sortDir: FlowLibrarySortDir =
      parsed.sortDir === "asc" || parsed.sortDir === "desc"
        ? parsed.sortDir
        : DEFAULT_FLOW_LIBRARY_SORT.sortDir;
    return { sortBy, sortDir };
  } catch {
    return DEFAULT_FLOW_LIBRARY_SORT;
  }
}

export function readFlowLibrarySort(userId: string): FlowLibrarySort {
  return getFlowLibrarySortSnapshot(userId);
}

export function writeFlowLibrarySort(userId: string, sort: FlowLibrarySort): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    flowLibrarySortStorageKey(userId),
    JSON.stringify(sort),
  );
  snapshotCache = null;
  emitFlowLibrarySort();
}
