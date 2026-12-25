import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { parseCube, type CubeLut } from "./parseCube";

export type CubeTextFetcher = (url: string) => Promise<string>;

export async function fetchCubeText(url: string): Promise<string> {
  let accessibleUrl = url;
  try {
    accessibleUrl = (await getOssAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }
  const response = await fetch(accessibleUrl, { mode: "cors", credentials: "omit" });
  if (!response.ok) {
    throw new Error(`COLOR_LUT_DOWNLOAD_HTTP_${response.status}`);
  }
  return response.text();
}

export const LUT_CACHE_MAX_ENTRIES = 8;

export function createLutCache(
  fetchText: CubeTextFetcher = fetchCubeText,
  { maxEntries = LUT_CACHE_MAX_ENTRIES }: { maxEntries?: number } = {},
) {
  // Map 按插入顺序迭代：命中时重新插入到末尾，淘汰时删第一个即最久未用。
  const entries = new Map<string, Promise<CubeLut>>();
  return {
    load(presetId: string, url: string): Promise<CubeLut> {
      const key = `${presetId}|${url}`;
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit);
        return hit;
      }
      const pending = fetchText(url).then(parseCube);
      entries.set(key, pending);
      while (entries.size > Math.max(1, maxEntries)) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      pending.catch(() => {
        if (entries.get(key) === pending) entries.delete(key);
      });
      return pending;
    },
    clear() {
      entries.clear();
    },
  };
}

export const lutCache = createLutCache();
