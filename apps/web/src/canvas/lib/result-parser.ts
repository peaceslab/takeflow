/**
 * 节点结果解析工具
 * 用于统一处理 flow_nodes.result 字段的序列化和反序列化
 */
import {
  normalizeSeedanceDraftMedia,
  type SeedanceDraftMedia,
} from "@canvas/lib/flow/seedanceDraft";

export interface MediaObject {
  url: string;
  assetId?: string;
  duration?: number;
  /** Seedance 2.0 满血版合规验证通过后可用的三方资产 URI，格式为 asset://asset-xxx */
  whiteCloudAssetUri?: string;
  /** Seedance 2.0 满血版合规验证通过后可用的方舟资产 URI，格式为 asset://... */
  arkAssetUri?: string;
  /** Seedance 2.0 补贴版合规验证通过后可用的 Dawnload 资产 URI，格式为 asset://... */
  dawnloadAssetUri?: string;
  /** Seedance 2.5 样片 / 正片标记，来自任务 items[0].metadata.seedanceDraft */
  seedanceDraft?: SeedanceDraftMedia;
}

/**
 * 直接解析result为媒体对象数组
 * 返回包含url和assetId的对象数组，便于组件直接使用
 * @param result - result 字段值
 * @returns 媒体对象数组
 */
export function parseMediaObjects(result: string | undefined): MediaObject[] {
  if (!result) return [];

  // 检查是否为JSON数组格式
  if (result.startsWith("[")) {
    try {
      const parsed = JSON.parse(result);
      if (Array.isArray(parsed)) {
        // 检查是否为新格式（对象数组）
        if (parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && 'url' in parsed[0]) {
          // 新格式：直接返回对象数组
          return parsed.map(item => ({
            url: item.url,
            assetId: item.assetId,
            duration: typeof item.duration === 'number' ? item.duration : undefined,
            whiteCloudAssetUri: typeof item.whiteCloudAssetUri === 'string' ? item.whiteCloudAssetUri : undefined,
            arkAssetUri: typeof item.arkAssetUri === 'string' ? item.arkAssetUri : undefined,
            dawnloadAssetUri: typeof item.dawnloadAssetUri === 'string' ? item.dawnloadAssetUri : undefined,
            seedanceDraft: normalizeSeedanceDraftMedia(item.seedanceDraft),
          })).filter(item => item.url);
        } else if (parsed.every(item => typeof item === 'string')) {
          // 兼容格式：字符串数组，转为对象格式
          return parsed.map(url => ({ url })).filter(item => item.url);
        }
      }
    } catch {
      // JSON 解析失败，当作单个 URL
      return [{ url: result }];
    }
  }

  // 旧格式：单个 URL（向后兼容）
  return [{ url: result }];
}

/**
 * 序列化媒体结果对象数组为存储格式
 * @param mediaObjects - 媒体对象数组，包含url和assetId
 * @returns JSON 数组字符串
 */
export function serializeMediaResult(mediaObjects: MediaObject[]): string {
  if (!mediaObjects || mediaObjects.length === 0) return "";
  return JSON.stringify(
    mediaObjects
      .filter(obj => obj.url)
      .map(obj => {
        const entry: MediaObject = { url: obj.url };
        if (obj.assetId !== undefined) entry.assetId = obj.assetId;
        if (typeof obj.duration === 'number') entry.duration = obj.duration;
        if (typeof obj.whiteCloudAssetUri === 'string') entry.whiteCloudAssetUri = obj.whiteCloudAssetUri;
        if (typeof obj.arkAssetUri === 'string') entry.arkAssetUri = obj.arkAssetUri;
        if (typeof obj.dawnloadAssetUri === 'string') entry.dawnloadAssetUri = obj.dawnloadAssetUri;
        if (obj.seedanceDraft) entry.seedanceDraft = obj.seedanceDraft;
        return entry;
      })
  );
}

/** 去重合并时可以互相补齐的字段；新增 MediaObject 可选字段记得加进来 */
const MERGEABLE_MEDIA_FIELDS = [
  "assetId",
  "duration",
  "whiteCloudAssetUri",
  "arkAssetUri",
  "dawnloadAssetUri",
  "seedanceDraft",
] as const;

function copyMediaFieldIfMissing<K extends keyof MediaObject>(
  target: MediaObject,
  source: MediaObject,
  key: K,
): boolean {
  if (target[key] !== undefined) return false;
  const value = source[key];
  if (value === undefined) return false;
  target[key] = value;
  return true;
}

/** 用 duplicate 补 kept 上缺失的字段，已有值不覆盖；无补充时返回原对象 */
function fillMissingMediaFields(
  kept: MediaObject,
  duplicate: MediaObject,
): MediaObject {
  const next = { ...kept };
  let changed = false;
  for (const key of MERGEABLE_MEDIA_FIELDS) {
    if (copyMediaFieldIfMissing(next, duplicate, key)) changed = true;
  }
  return changed ? next : kept;
}

/**
 * 任务完成会把 items 追加进节点 result（再次生成要留下旧图）。
 * 同一次完成若被 Realtime/轮询处理两遍，必须按 assetId/url 去重，否则会出现两张一样的图。
 *
 * 去重时不能直接丢弃后到的那份：existing 上可能已经写了合规 URI、duration 等
 * 任务 items 里没有的字段，整条扔掉会让已通过的合规态在画布上退回未验证。
 */
export function mergeUniqueMediaObjects(
  incoming: MediaObject[],
  existing: MediaObject[],
): MediaObject[] {
  const indexByAssetId = new Map<string, number>();
  const indexByUrl = new Map<string, number>();
  const merged: MediaObject[] = [];

  const register = (obj: MediaObject, index: number) => {
    if (obj.assetId) indexByAssetId.set(obj.assetId, index);
    if (obj.url) indexByUrl.set(obj.url, index);
  };

  for (const obj of [...incoming, ...existing]) {
    if (!obj.url) continue;
    const hitIndex =
      (obj.assetId ? indexByAssetId.get(obj.assetId) : undefined) ??
      indexByUrl.get(obj.url);
    if (hitIndex !== undefined) {
      const filled = fillMissingMediaFields(merged[hitIndex], obj);
      merged[hitIndex] = filled;
      // 合并后可能多出 assetId，一并登记，第三份重复也能命中
      register(filled, hitIndex);
      continue;
    }
    register(obj, merged.length);
    merged.push(obj);
  }
  return merged;
}

/**
 * 判断 result 是否为媒体类型（JSON 数组格式）
 * @param result - result 字段值
 * @returns 是否为媒体结果
 */
export function isMediaResult(result: string | undefined): boolean {
  if (!result) return false;
  return result.startsWith("[");
}
