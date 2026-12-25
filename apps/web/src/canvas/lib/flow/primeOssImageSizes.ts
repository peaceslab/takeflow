import { rememberOssImageFileSize } from "@canvas/lib/api/oss";

const ASSET_ID_KEYS = new Set(["assetId", "assetsId", "asset_id", "assets_id"]);
const URL_KEYS = new Set(["url", "oss_url", "ossUrl", "src"]);

function walkPrime(
  value: unknown,
  assetFileSizes: Record<string, number>,
  pendingUrl: { url?: string; assetId?: string } = {},
): void {
  if (value == null) return;

  if (Array.isArray(value)) {
    for (const item of value) walkPrime(item, assetFileSizes);
    return;
  }

  if (typeof value !== "object") return;

  const record = value as Record<string, unknown>;
  let url = pendingUrl.url;
  let assetId = pendingUrl.assetId;

  for (const [key, child] of Object.entries(record)) {
    if (URL_KEYS.has(key) && typeof child === "string" && child.trim()) {
      url = child.trim();
    }
    if (ASSET_ID_KEYS.has(key) && typeof child === "string" && child.trim()) {
      assetId = child.trim().toLowerCase();
    }
  }

  if (url && assetId && Number.isFinite(assetFileSizes[assetId])) {
    rememberOssImageFileSize(url, assetFileSizes[assetId]);
  }

  for (const child of Object.values(record)) {
    if (child && typeof child === "object") {
      walkPrime(child, assetFileSizes);
    }
  }
}

/** 用 getProject 带回的 assetFileSizes，按节点 result 里的 url+assetId 注入 OSS size 缓存 */
export function primeOssImageSizesFromFlowNodes(
  nodes: Array<{ result?: string | null }> | undefined,
  assetFileSizes: Record<string, number> | undefined,
): void {
  if (!nodes?.length || !assetFileSizes || Object.keys(assetFileSizes).length === 0) {
    return;
  }

  const normalized: Record<string, number> = {};
  for (const [id, size] of Object.entries(assetFileSizes)) {
    if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
      normalized[id.toLowerCase()] = size;
    }
  }

  for (const node of nodes) {
    const raw = node.result?.trim();
    if (!raw) continue;
    if (!(raw.startsWith("[") || raw.startsWith("{"))) continue;
    try {
      walkPrime(JSON.parse(raw), normalized);
    } catch {
      // ignore malformed result
    }
  }
}
