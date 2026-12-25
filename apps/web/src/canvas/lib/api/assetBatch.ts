/** 与后端 batch-status 一致：一次最多 100 个，放在 POST body 里。 */
export const ASSET_BATCH_STATUS_LIMIT = 100;

const BATCH_REQUEST_CONCURRENCY = 4;

/** 去重后按上限切批，避免一次 POST 超过服务端 100 个的限制。 */
export function chunkAssetIds(
  assetIds: string[],
  limit = ASSET_BATCH_STATUS_LIMIT,
): string[][] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const id of assetIds) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }

  const chunks: string[][] = [];
  for (let index = 0; index < unique.length; index += limit) {
    chunks.push(unique.slice(index, index + limit));
  }
  return chunks;
}

/**
 * 分批查询。某一批失败时保留其余批次的结果；全部失败才抛出。
 */
export async function requestAssetStatusBatches<T>(
  assetIds: string[],
  requestBatch: (batch: string[]) => Promise<{ statuses?: T[] }>,
): Promise<{ statuses: T[] }> {
  const chunks = chunkAssetIds(assetIds);
  if (chunks.length === 0) return { statuses: [] };

  const statuses: T[] = [];
  const errors: unknown[] = [];

  for (let index = 0; index < chunks.length; index += BATCH_REQUEST_CONCURRENCY) {
    const wave = chunks.slice(index, index + BATCH_REQUEST_CONCURRENCY);
    const settled = await Promise.allSettled(wave.map((batch) => requestBatch(batch)));
    for (const result of settled) {
      if (result.status === "fulfilled") {
        statuses.push(...(result.value?.statuses ?? []));
      } else {
        errors.push(result.reason);
      }
    }
  }

  if (errors.length > 0 && statuses.length > 0) {
    console.warn(
      `[batch-status] ${errors.length} 批查询失败，已返回其余 ${statuses.length} 条`,
      errors[0],
    );
  }
  if (statuses.length === 0 && errors.length > 0) {
    throw errors[0];
  }
  return { statuses };
}
