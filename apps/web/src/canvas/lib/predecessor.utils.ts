import type { PredecessorNodeData } from '@canvas/lib/flow/predecessor';
import { parseMediaObjects } from '@canvas/lib/result-parser';

/**
 * 判断前置节点是否为图片类型（图片节点或图片类型的上传节点）
 * @param input 前置节点数据
 * @param getNodes 获取所有节点的函数（可选，用于检查 uploadedFileType）
 * @returns 是否为图片类型
 */
export function isImageInput(
  input: PredecessorNodeData,
  getNodes?: () => Array<{ id: string; data?: Record<string, unknown> }>
): boolean {
  // 检查图片节点和处理结果节点（它们本身就是图片类型）
  if ((input.nodeType === 'imageNode' || input.nodeType === 'processedImageNode') && input.result) {
    return true;
  }
  
  // 检查上传节点（图片类型）
  if (input.nodeType !== 'uploadNode' || !input.result) return false;
  
  // 优先检查 uploadedFileType（如果提供了 getNodes 函数）
  if (getNodes) {
    const allNodes = getNodes();
    const uploadNode = allNodes.find((n) => n.id === input.nodeId);
    if (uploadNode?.data?.uploadedFileType === "image") {
      return true;
    }
  }
  
  // 回退到 URL 扩展名判断
  const mediaObjects = parseMediaObjects(input.result as string);
  return mediaObjects.some((obj) => {
    const url = obj.url.toLowerCase();
    return (
      url.endsWith(".jpg") ||
      url.endsWith(".jpeg") ||
      url.endsWith(".png") ||
      url.endsWith(".gif") ||
      url.endsWith(".webp") ||
      url.endsWith(".svg") ||
      url.includes("/image/")
    );
  });
}

/**
 * 判断前置节点是否为音频类型（音频节点或音频类型的上传节点）
 * @param input 前置节点数据
 * @param getNodes 获取所有节点的函数（可选，用于检查 uploadedFileType）
 * @returns 是否为音频类型
 */
export function isAudioInput(
  input: PredecessorNodeData,
  getNodes?: () => Array<{ id: string; data?: Record<string, unknown> }>
): boolean {
  // 检查音频节点和音频处理结果节点
  if (
    (input.nodeType === 'audioNode' || input.nodeType === 'processedAudioNode') &&
    input.result
  ) {
    return true;
  }
  
  // 检查上传节点（音频类型）
  if (input.nodeType !== 'uploadNode' || !input.result) return false;
  
  // 优先检查 uploadedFileType（如果提供了 getNodes 函数）
  if (getNodes) {
    const allNodes = getNodes();
    const uploadNode = allNodes.find((n) => n.id === input.nodeId);
    if (uploadNode?.data?.uploadedFileType === "audio") {
      return true;
    }
  }
  
  // 回退到 URL 扩展名判断
  const mediaObjects = parseMediaObjects(input.result as string);
  return mediaObjects.some((obj) => {
    const url = obj.url.toLowerCase();
    return (
      url.endsWith(".mp3") ||
      url.endsWith(".wav") ||
      url.endsWith(".m4a") ||
      url.endsWith(".ogg") ||
      url.endsWith(".aac") ||
      url.endsWith(".flac") ||
      url.includes("/audio/")
    );
  });
}

export function isVideoInput(
  input: PredecessorNodeData,
  getNodes?: () => Array<{ id: string; data?: Record<string, unknown> }>,
): boolean {
  if (
    (input.nodeType === 'videoNode' || input.nodeType === 'processedVideoNode') &&
    input.result
  ) {
    return true;
  }

  if (input.nodeType !== 'uploadNode' || !input.result) return false;

  if (getNodes) {
    const allNodes = getNodes();
    const uploadNode = allNodes.find((n) => n.id === input.nodeId);
    if (uploadNode?.data?.uploadedFileType === 'video') {
      return true;
    }
  }

  const mediaObjects = parseMediaObjects(input.result as string);
  return mediaObjects.some((obj) => {
    const url = obj.url.toLowerCase();
    return (
      url.endsWith('.mp4') ||
      url.endsWith('.mov') ||
      url.endsWith('.webm') ||
      url.endsWith('.avi') ||
      url.endsWith('.mkv') ||
      url.includes('/video/')
    );
  });
}

/**
 * 处理前置节点数据的选项
 */
export interface ProcessPredecessorDataOptions {
  /** 是否收集图片（默认 true） */
  collectImages?: boolean;
  /** 是否收集视频（默认 false） */
  collectVideos?: boolean;
  /** 是否收集音频（默认 false） */
  collectAudios?: boolean;
  /** 获取所有节点的函数（用于检查 uploadedFileType，在收集图片或音频时需要） */
  getNodes?: () => Array<{ id: string; data?: Record<string, unknown> }>;
  /**
   * 图片 URL 的期望顺序（旧版拖拽排序，刷新后可能因签名参数对不上）
   * 仅在没有 imageNodeOrder 时作为回退
   */
  imageOrder?: string[];
  /** 图片前置节点 ID 顺序（刷新后仍稳定） */
  imageNodeOrder?: string[];
  /** 视频前置节点 ID 顺序 */
  videoNodeOrder?: string[];
  /** 音频前置节点 ID 顺序 */
  audioNodeOrder?: string[];
  /** 视频 URL 的期望顺序（旧版回退） */
  videoOrder?: string[];
  /** 音频 URL 的期望顺序（旧版回退） */
  audioOrder?: string[];
}

export interface PredecessorMediaItem {
  nodeId: string;
  url: string;
  assetId?: string;
}

export type PredecessorPanelMedia = {
  images: string[];
  videos: string[];
  audios?: string[];
  imageNodeIds?: string[];
  videoNodeIds?: string[];
  audioNodeIds?: string[];
  videoDurations?: Record<string, number>;
  audioDurations?: Record<string, number>;
};

const PREDECESSOR_NODE_ORDER_KEYS = [
  "predecessorImageNodeOrder",
  "predecessorVideoNodeOrder",
  "predecessorAudioNodeOrder",
] as const;

/**
 * 按给定顺序对字符串列表排序；未出现在顺序表中的项保持原有相对顺序并排在后面
 */
export function sortUrlsByOrder(urls: string[], order?: string[]): string[] {
  if (!order || order.length === 0 || urls.length <= 1) return urls;

  const orderMap = new Map<string, number>();
  order.forEach((url, index) => {
    // 只记录第一次出现的位置，后续重复忽略
    if (!orderMap.has(url)) {
      orderMap.set(url, index);
    }
  });

  return urls
    .slice()
    .sort((a, b) => {
      const ia = orderMap.has(a) ? orderMap.get(a)! : Number.MAX_SAFE_INTEGER;
      const ib = orderMap.has(b) ? orderMap.get(b)! : Number.MAX_SAFE_INTEGER;
      return ia - ib;
    });
}

/**
 * 解析当前前置媒体项应使用的节点 ID 顺序。
 * 优先用已保存的节点 ID；没有则把旧版 URL 顺序映射成节点 ID。
 */
export function resolvePredecessorNodeOrder(params: {
  items: PredecessorMediaItem[];
  nodeOrder?: string[];
  urlOrder?: string[];
}): string[] {
  const currentIds = params.items.map((item) => item.nodeId);
  if (currentIds.length === 0) return [];

  if (params.nodeOrder && params.nodeOrder.length > 0) {
    return sortUrlsByOrder(currentIds, params.nodeOrder);
  }

  if (params.urlOrder && params.urlOrder.length > 0) {
    const urlToNodeId = new Map<string, string>();
    for (const item of params.items) {
      if (!urlToNodeId.has(item.url)) {
        urlToNodeId.set(item.url, item.nodeId);
      }
    }
    const mappedIds = params.urlOrder
      .map((url) => urlToNodeId.get(url))
      .filter((nodeId): nodeId is string => !!nodeId);
    return sortUrlsByOrder(currentIds, mappedIds);
  }

  return currentIds;
}

function sortMediaItemsByNodeOrder<T extends PredecessorMediaItem>(
  items: T[],
  nodeOrder?: string[],
  urlOrder?: string[],
): T[] {
  if (items.length <= 1) return items;
  const orderedIds = resolvePredecessorNodeOrder({ items, nodeOrder, urlOrder });
  const byNodeId = new Map(items.map((item) => [item.nodeId, item]));
  const used = new Set<string>();
  const ordered: T[] = [];
  for (const nodeId of orderedIds) {
    const item = byNodeId.get(nodeId);
    if (!item || used.has(nodeId)) continue;
    used.add(nodeId);
    ordered.push(item);
  }
  for (const item of items) {
    if (used.has(item.nodeId)) continue;
    ordered.push(item);
  }
  return ordered;
}

function hasAlignedNodeIds(urls?: string[], nodeIds?: string[]): boolean {
  return !!urls && !!nodeIds && urls.length > 0 && urls.length === nodeIds.length;
}

/** 只有 ID 与媒体 1:1 时才允许把顺序写入节点 data */
export function canPersistPredecessorNodeOrder(order: {
  images?: string[];
  videos?: string[];
  audios?: string[];
  imageNodeIds?: string[];
  videoNodeIds?: string[];
  audioNodeIds?: string[];
}): boolean {
  const images = order.images ?? [];
  const videos = order.videos ?? [];
  const audios = order.audios ?? [];
  if (images.length > 0 && !hasAlignedNodeIds(images, order.imageNodeIds)) return false;
  if (videos.length > 0 && !hasAlignedNodeIds(videos, order.videoNodeIds)) return false;
  if (audios.length > 0 && !hasAlignedNodeIds(audios, order.audioNodeIds)) return false;
  return true;
}

function sameStringArray(a?: string[], b?: string[]): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function alignMediaLane(
  prevUrls: string[],
  prevIds: string[],
  nextUrls: string[],
  nextIds: string[],
): { urls: string[]; nodeIds: string[] } {
  if (!hasAlignedNodeIds(nextUrls, nextIds)) {
    return { urls: nextUrls, nodeIds: nextIds };
  }
  if (!hasAlignedNodeIds(prevUrls, prevIds)) {
    return { urls: nextUrls, nodeIds: nextIds };
  }

  const nextById = new Map(nextIds.map((id, index) => [id, nextUrls[index] ?? ""]));
  const used = new Set<string>();
  const urls: string[] = [];
  const nodeIds: string[] = [];

  for (const id of prevIds) {
    const url = nextById.get(id);
    if (url === undefined) continue;
    used.add(id);
    urls.push(url);
    nodeIds.push(id);
  }
  for (let index = 0; index < nextIds.length; index += 1) {
    const id = nextIds[index];
    if (used.has(id)) continue;
    urls.push(nextUrls[index] ?? "");
    nodeIds.push(id);
  }
  return { urls, nodeIds };
}

/** 用 nodeId 对齐上游媒体：换第一张只更新 URL，保留本地拖拽顺序 */
export function alignPredecessorPanelMedia<T extends PredecessorPanelMedia>(
  prev: T,
  next: T,
): T {
  const images = alignMediaLane(
    prev.images ?? [],
    prev.imageNodeIds ?? [],
    next.images ?? [],
    next.imageNodeIds ?? [],
  );
  const videos = alignMediaLane(
    prev.videos ?? [],
    prev.videoNodeIds ?? [],
    next.videos ?? [],
    next.videoNodeIds ?? [],
  );
  const audios = alignMediaLane(
    prev.audios ?? [],
    prev.audioNodeIds ?? [],
    next.audios ?? [],
    next.audioNodeIds ?? [],
  );

  if (
    sameStringArray(images.urls, prev.images) &&
    sameStringArray(images.nodeIds, prev.imageNodeIds) &&
    sameStringArray(videos.urls, prev.videos) &&
    sameStringArray(videos.nodeIds, prev.videoNodeIds) &&
    sameStringArray(audios.urls, prev.audios) &&
    sameStringArray(audios.nodeIds, prev.audioNodeIds)
  ) {
    return prev;
  }

  return {
    ...next,
    images: images.urls,
    imageNodeIds: images.nodeIds,
    videos: videos.urls,
    videoNodeIds: videos.nodeIds,
    audios: audios.urls,
    audioNodeIds: audios.nodeIds,
  };
}

/** 复制粘贴 / snippet 插入时把保存的前置 node ID 映射到新 ID */
export function remapPredecessorNodeOrderFields(
  data: Record<string, unknown>,
  idMap: ReadonlyMap<string, string>,
): Record<string, unknown> {
  const next = { ...data };
  for (const key of PREDECESSOR_NODE_ORDER_KEYS) {
    const value = next[key];
    if (!Array.isArray(value)) continue;
    const remapped = value
      .map((id) => (typeof id === "string" ? idMap.get(id) : undefined))
      .filter((id): id is string => !!id);
    if (remapped.length > 0) {
      next[key] = remapped;
    } else {
      delete next[key];
    }
  }
  return next;
}

/** 拖拽 / 生成时写入节点 data 的前置顺序字段；空 ID 不覆盖已保存顺序 */
export function buildPredecessorNodeOrderData(order: {
  imageNodeIds?: string[];
  videoNodeIds?: string[];
  audioNodeIds?: string[];
}): {
  predecessorImageNodeOrder?: string[];
  predecessorVideoNodeOrder?: string[];
  predecessorAudioNodeOrder?: string[];
  predecessorImageOrder?: undefined;
  predecessorVideoOrder?: undefined;
  predecessorAudioOrder?: undefined;
} {
  const data: ReturnType<typeof buildPredecessorNodeOrderData> = {};
  if (order.imageNodeIds && order.imageNodeIds.length > 0) {
    data.predecessorImageNodeOrder = order.imageNodeIds;
    data.predecessorImageOrder = undefined;
  }
  if (order.videoNodeIds && order.videoNodeIds.length > 0) {
    data.predecessorVideoNodeOrder = order.videoNodeIds;
    data.predecessorVideoOrder = undefined;
  }
  if (order.audioNodeIds && order.audioNodeIds.length > 0) {
    data.predecessorAudioNodeOrder = order.audioNodeIds;
    data.predecessorAudioOrder = undefined;
  }
  return data;
}

/**
 * 处理前置节点数据的结果
 */
export interface ProcessedPredecessorData {
  /** 收集到的文本内容 */
  texts: string[];
  /** 收集到的图片 URL（只取第一张，与显示保持一致） */
  images: string[];
  /** 与 images 一一对应的前置节点 ID */
  imageNodeIds: string[];
  /** 收集到的视频 URL（只取第一个） */
  videos: string[];
  /** 与 videos 一一对应的前置节点 ID */
  videoNodeIds: string[];
  /** 收集到的音频 URL（只取第一个） */
  audios: string[];
  /** 与 audios 一一对应的前置节点 ID */
  audioNodeIds: string[];
  /** 实际参与本次生成的输入资产ID（按出现顺序去重） */
  inputAssetIds: string[];
  /**
   * 视频 URL → 时长（秒）的映射表
   * 仅包含已存储了时长信息的视频，未知时长的视频不出现在此 map 中
   */
  videoDurations: Record<string, number>;
  /**
   * 音频 URL → 时长（秒）的映射表
   * 仅包含已存储了时长信息的音频
   */
  audioDurations: Record<string, number>;
  /**
   * OSS URL → 合规资产 URI（asset://asset-xxx）的映射表
   * 仅包含已完成 Seedance 2.0 满血版合规验证的素材
   * 生成时若 provider 为 whitecloud-seedance-2.0，应将 URL 替换为对应的 URI
   */
  whiteCloudAssetUriMap: Record<string, string>;
  /**
   * OSS URL → 满血版合规资产 URI（asset://...）的映射表
   * 生成时若 provider 为 jimeng-seedance-2.0 / 2.5 / 2.0-fast / 2.0-mini，应将 URL 替换为对应的 URI
   */
  arkAssetUriMap: Record<string, string>;
  /**
   * OSS URL → 补贴版合规资产 URI（asset://...）的映射表
   * 生成时若 provider 为 dawnload-seedance-2.0，应将 URL 替换为对应的 URI
   */
  dawnloadAssetUriMap: Record<string, string>;
}

/**
 * 统一处理前置节点数据
 *
 * 从已完成的前置节点中收集：
 * - 文本节点的内容
 * - 图片节点的图片 URL（只取第一张，与显示逻辑保持一致）
 * - 视频节点的视频 URL（只取第一个）
 * - 音频节点的音频 URL（只取第一个）
 *
 * @param completedInputs 已完成的前置节点数据
 * @param options 处理选项
 * @returns 处理后的前置节点数据
 *
 * @example
 * // 基本用法：收集文本和图片
 * const { texts, images } = processPredecessorData(completedInputs);
 *
 * @example
 * // 高级用法：收集文本、图片和视频
 * const { texts, images, videos } = processPredecessorData(completedInputs, {
 *   collectImages: true,
 *   collectVideos: true,
 * });
 */
export function processPredecessorData(
  completedInputs: PredecessorNodeData[],
  options: ProcessPredecessorDataOptions = {}
): ProcessedPredecessorData {
  const {
    collectImages = true,
    collectVideos = false,
    collectAudios = false,
    getNodes,
    imageOrder,
    imageNodeOrder,
    videoNodeOrder,
    audioNodeOrder,
    videoOrder,
    audioOrder,
  } = options;

  // 📝 收集所有前置文本节点的结果
  const texts = completedInputs
    .filter(input => input.nodeType === 'textNode' && input.result)
    .map(input => String(input.result).trim())
    .filter(text => text);

  // 🖼️ 收集前置图片节点和图片类型的上传节点的图片 URL（只取第一张，与显示保持一致）
  // 使用统一的类型判断逻辑：优先检查 uploadedFileType，回退到 URL 扩展名判断
  const imageItems = collectImages
    ? completedInputs
        .filter((input) => isImageInput(input, getNodes))
        .map((input): PredecessorMediaItem | null => {
          const objs = parseMediaObjects(input.result as string);
          if (objs.length === 0) return null;
          return {
            nodeId: input.nodeId,
            url: objs[0].url,
            assetId: objs[0].assetId,
          };
        })
        .filter((item): item is PredecessorMediaItem => item !== null)
    : [];
  const orderedImageItems = sortMediaItemsByNodeOrder(
    imageItems,
    imageNodeOrder,
    imageOrder,
  );
  const images = orderedImageItems.map((item) => item.url);
  const imageNodeIds = orderedImageItems.map((item) => item.nodeId);

  const imageAssetIds = orderedImageItems
    .map((item) => item.assetId)
    .filter((assetId): assetId is string => !!assetId);

  // 🎥 收集前置视频节点的视频 URL（只取第一个）
  const videoItems = collectVideos
    ? completedInputs
        .filter((input) => isVideoInput(input, getNodes))
        .map((input) => {
          const objs = parseMediaObjects(input.result as string);
          return objs.length > 0
            ? { nodeId: input.nodeId, url: objs[0].url, media: objs[0] }
            : null;
        })
        .filter(
          (
            item,
          ): item is PredecessorMediaItem & {
            media: ReturnType<typeof parseMediaObjects>[number];
          } => item !== null,
        )
    : [];
  const orderedVideoItems = sortMediaItemsByNodeOrder(
    videoItems,
    videoNodeOrder,
    videoOrder,
  );
  const videoMediaObjects = orderedVideoItems.map((item) => item.media);

  const videos = videoMediaObjects.map(obj => obj.url);
  const videoNodeIds = orderedVideoItems.map((item) => item.nodeId);

  // url → duration 映射（仅包含有存储时长的视频）
  const videoDurations: Record<string, number> = {};
  for (const obj of videoMediaObjects) {
    if (typeof obj.duration === 'number' && obj.duration > 0) {
      videoDurations[obj.url] = obj.duration;
    }
  }

  const videoAssetIds = videoMediaObjects
    .map(obj => obj.assetId)
    .filter((assetId): assetId is string => !!assetId);

  // 🎵 收集前置音频节点和上传节点的音频（只取第一个）
  const audioItems = collectAudios
    ? completedInputs
        .filter((input) => isAudioInput(input, getNodes))
        .map((input) => {
          const objs = parseMediaObjects(input.result as string);
          return objs.length > 0
            ? { nodeId: input.nodeId, url: objs[0].url, media: objs[0] }
            : null;
        })
        .filter(
          (
            item,
          ): item is PredecessorMediaItem & {
            media: ReturnType<typeof parseMediaObjects>[number];
          } => item !== null,
        )
    : [];
  const orderedAudioItems = sortMediaItemsByNodeOrder(
    audioItems,
    audioNodeOrder,
    audioOrder,
  );
  const audioMediaObjects = orderedAudioItems.map((item) => item.media);

  const audios = audioMediaObjects.map((obj) => obj.url);
  const audioNodeIds = orderedAudioItems.map((item) => item.nodeId);

  const audioDurations: Record<string, number> = {};
  for (const obj of audioMediaObjects) {
    if (typeof obj.duration === "number" && obj.duration > 0) {
      audioDurations[obj.url] = obj.duration;
    }
  }

  const audioAssetIds = audioMediaObjects
    .map((obj) => obj.assetId)
    .filter((assetId): assetId is string => !!assetId);

  const inputAssetIds = Array.from(new Set([...imageAssetIds, ...videoAssetIds, ...audioAssetIds]));

  // 🟣 构建 whiteCloudAssetUriMap: OSS URL → asset://asset-xxx
  // 遍历所有收集到的前置节点，提取 result[0] 中的 whiteCloudAssetUri
  const whiteCloudAssetUriMap: Record<string, string> = {};
  for (const input of completedInputs) {
    if (!input.result) continue;
    const items = parseMediaObjects(input.result as string);
    const first = items[0];
    if (first?.url && first?.whiteCloudAssetUri) {
      whiteCloudAssetUriMap[first.url] = first.whiteCloudAssetUri;
    }
  }

  // 满血版合规：映射 result 中所有带 arkAssetUri 的项（不仅 result[0]）
  const arkAssetUriMap: Record<string, string> = {};
  for (const input of completedInputs) {
    if (!input.result) continue;
    const items = parseMediaObjects(input.result as string);
    for (const item of items) {
      if (item?.url && item?.arkAssetUri) {
        arkAssetUriMap[item.url] = item.arkAssetUri;
      }
    }
  }

  // 补贴版合规：映射 result 中所有带 dawnloadAssetUri 的项（不仅 result[0]）
  const dawnloadAssetUriMap: Record<string, string> = {};
  for (const input of completedInputs) {
    if (!input.result) continue;
    const items = parseMediaObjects(input.result as string);
    for (const item of items) {
      if (item?.url && item?.dawnloadAssetUri) {
        dawnloadAssetUriMap[item.url] = item.dawnloadAssetUri;
      }
    }
  }

  return {
    texts,
    images,
    imageNodeIds,
    videos,
    videoNodeIds,
    audios,
    audioNodeIds,
    inputAssetIds,
    videoDurations,
    audioDurations,
    whiteCloudAssetUriMap,
    arkAssetUriMap,
    dawnloadAssetUriMap,
  };
}
