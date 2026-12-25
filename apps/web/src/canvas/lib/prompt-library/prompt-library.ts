/**
 * 提示词库：从标准 JSON 源拉取提示词，按来源缓存到 IndexedDB。
 * 内置来源读 yukkcat/image-prompts 每日同步发布的 dist/sources/<id>.json（MIT，提示词版权归上游）。
 */

export type PromptSource = {
  id: string;
  name: string;
  /** 依次尝试，第一个成功的生效 */
  urls: string[];
  homepage: string;
  builtIn: boolean;
};

export type PromptItem = {
  id: string;
  sourceId: string;
  title: string;
  prompt: string;
  description: string;
  coverUrl: string;
  tags: string[];
  author: string;
  sourceUrl: string;
  imageModel: string;
  createdAt: string;
};

const REGISTRY_MIRRORS = [
  "https://cdn.jsdelivr.net/gh/yukkcat/image-prompts@main/dist/sources",
  "https://raw.githubusercontent.com/yukkcat/image-prompts/main/dist/sources",
];

function registrySource(id: string, name: string, homepage: string): PromptSource {
  return {
    id,
    name,
    urls: REGISTRY_MIRRORS.map((base) => `${base}/${id}.json`),
    homepage,
    builtIn: true,
  };
}

export const BUILT_IN_PROMPT_SOURCES: PromptSource[] = [
  registrySource("youmind-gpt-image-2", "YouMind GPT Image 2", "https://github.com/YouMind-OpenLab/awesome-gpt-image-2"),
  registrySource("youmind-nano-banana-pro", "YouMind Nano Banana Pro", "https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts"),
  registrySource("banana-prompt-quicker", "Banana Prompt Quicker", "https://glidea.github.io/banana-prompt-quicker/"),
  registrySource("freestylefly-gpt-image-2", "Freestylefly GPT Image 2", "https://github.com/freestylefly/awesome-gpt-image-2"),
  registrySource("davidwu-gpt-image2-prompts", "DavidWu GPT Image 2", "https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts"),
  registrySource("awesome-gpt-image", "Awesome GPT Image", "https://github.com/ZeroLu/awesome-gpt-image"),
  registrySource("awesome-gpt4o-image-prompts", "Awesome GPT-4o", "https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts"),
];

/** 上游每天同步一次，超过这个时长才在后台刷新 */
export const PROMPT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

// ── 规范化 ──────────────────────────────────────────────────────────

function str(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function strList(value: unknown) {
  return Array.isArray(value) ? value.map(str).filter(Boolean) : [];
}

function absolute(base: string, path: string) {
  if (!path) return "";
  try {
    const url = new URL(path, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

export function normalizePromptItems(raw: unknown, source: PromptSource, baseUrl: string): PromptItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
      ? (raw as { items: unknown[] }).items
      : null;
  if (!list) throw new Error("格式错误：根节点必须是数组");

  const seen = new Set<string>();
  const items: PromptItem[] = [];
  list.forEach((value, index) => {
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    const title = str(record.title);
    const prompt = str(record.prompt);
    if (!title || !prompt) return;
    const id = str(record.id) || `${source.id}:${index + 1}`;
    if (seen.has(id)) return;
    seen.add(id);
    const refs = strList(record.referenceImageUrls).map((url) => absolute(baseUrl, url)).filter(Boolean);
    items.push({
      id,
      sourceId: source.id,
      title,
      prompt,
      description: str(record.description),
      coverUrl: absolute(baseUrl, str(record.coverUrl)) || refs[0] || "",
      tags: strList(record.tags),
      author: str(record.author),
      sourceUrl: absolute(baseUrl, str(record.sourceUrl)) || source.homepage,
      imageModel: str(record.imageModel),
      createdAt: str(record.createdAt),
    });
  });
  return items;
}

export async function fetchPromptSource(source: PromptSource, signal?: AbortSignal): Promise<PromptItem[]> {
  let lastError: unknown = null;
  for (const url of source.urls) {
    try {
      const response = await fetch(url, { cache: "no-store", signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const items = normalizePromptItems(await response.json(), source, url);
      if (source.builtIn && items.length === 0) throw new Error("没有解析到有效提示词");
      return items;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw new Error(
    `「${source.name}」拉取失败：${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

// ── IndexedDB 缓存 ─────────────────────────────────────────────────

const DB_NAME = "takeflow-prompt-library";
const STORE = "sources";

export type PromptSourceCache = {
  sourceId: string;
  /** 来源地址变了，旧缓存作废 */
  signature: string;
  items: PromptItem[];
  fetchedAt: number;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb() {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function sourceSignature(source: PromptSource) {
  return source.urls.join("|");
}

async function readCache(source: PromptSource): Promise<PromptSourceCache | null> {
  try {
    const db = await openDb();
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(source.id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const cache = value as PromptSourceCache | undefined;
    return cache && cache.signature === sourceSignature(source) ? cache : null;
  } catch {
    return null;
  }
}

async function writeCache(cache: PromptSourceCache) {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(cache, cache.sourceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // 缓存写不进去只影响下次打开的速度
  }
}

export async function deletePromptSourceCache(sourceId: string) {
  try {
    const db = await openDb();
    db.transaction(STORE, "readwrite").objectStore(STORE).delete(sourceId);
  } catch {
    // ignore
  }
}

const inflight = new Map<string, Promise<PromptSourceCache>>();

/** 强制从网络拉取；失败时抛错，旧缓存保持不动 */
export function refreshPromptSource(source: PromptSource): Promise<PromptSourceCache> {
  const key = `${source.id}|${sourceSignature(source)}`;
  const running = inflight.get(key);
  if (running) return running;
  const task = fetchPromptSource(source)
    .then(async (items) => {
      const cache: PromptSourceCache = {
        sourceId: source.id,
        signature: sourceSignature(source),
        items,
        fetchedAt: Date.now(),
      };
      await writeCache(cache);
      return cache;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}

/**
 * 有缓存就立刻返回缓存；缓存过期时在后台刷新，刷新成功通过 onRefreshed 回传。
 * 没有缓存时等网络结果。
 */
export async function loadPromptSource(
  source: PromptSource,
  onRefreshed?: (cache: PromptSourceCache) => void,
): Promise<PromptSourceCache> {
  const cached = await readCache(source);
  if (cached) {
    if (Date.now() - cached.fetchedAt >= PROMPT_CACHE_TTL_MS) {
      void refreshPromptSource(source).then(onRefreshed, () => undefined);
    }
    return cached;
  }
  return refreshPromptSource(source);
}

export function matchesPromptKeyword(item: PromptItem, keyword: string) {
  if (!keyword) return true;
  const haystack = `${item.title}\n${item.description}\n${item.prompt}\n${item.tags.join(" ")}`.toLowerCase();
  return keyword
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}
