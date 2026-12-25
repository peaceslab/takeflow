import { getAsset } from "@canvas/lib/api/assets";
import { resolveSlashImageLabelFromPresetId } from "@canvas/lib/flow/slash-image-presets";
import type { MediaObject } from "@canvas/lib/result-parser";
import type { Asset } from "@canvas/types/asset";

export type DetachedResultKind = "image" | "video" | "audio";

/** 拆出新节点时写回操作区的生成时配置 */
export type DetachedResultNodeData = {
  prompt?: string;
  slashPresetId?: string;
  slashTagLabel?: string;
  provider?: string;
  aspectRatio?: string;
  resolution?: string;
  videoMode?: string;
  videoAspectRatio?: string;
  videoResolution?: string;
  videoDuration?: number;
};

type DetachedAssetFields = Pick<
  Asset,
  | "prompt"
  | "slash_preset_id"
  | "provider"
  | "generation_mode"
  | "aspect_ratio"
  | "resolution"
  | "duration"
>;

function trimmed(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 与资产入库一致，四舍五入到整数秒。0 和空值视为没有秒数。 */
function durationSeconds(value: unknown): number | undefined {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return undefined;
  const rounded = Math.round(parsed);
  if (rounded > 0 || rounded === -1) return rounded;
  return undefined;
}

/**
 * 把资产上保存的生成配置映射成节点操作区字段。
 * 图片：模型、比例、分辨率、「/」指令。
 * 视频：模型、生成模式、比例、分辨率、秒数。
 * 音频：模型。音色和风格没有写在资产上。
 */
export function detachedResultNodeDataFromAsset(
  asset: DetachedAssetFields,
  kind: DetachedResultKind,
): DetachedResultNodeData {
  const data: DetachedResultNodeData = {};
  const prompt = trimmed(asset.prompt);
  const provider = trimmed(asset.provider);
  const aspectRatio = trimmed(asset.aspect_ratio);
  const resolution = trimmed(asset.resolution);
  const generationMode = trimmed(asset.generation_mode);

  if (prompt) data.prompt = prompt;
  if (provider) data.provider = provider;

  if (kind === "image") {
    const slashPresetId = trimmed(asset.slash_preset_id);
    if (slashPresetId) {
      data.slashPresetId = slashPresetId;
      const label = resolveSlashImageLabelFromPresetId(slashPresetId);
      if (label) data.slashTagLabel = label;
    }
    if (aspectRatio) data.aspectRatio = aspectRatio;
    if (resolution) data.resolution = resolution;
  } else if (kind === "video") {
    if (generationMode) data.videoMode = generationMode;
    if (aspectRatio) data.videoAspectRatio = aspectRatio;
    if (resolution) data.videoResolution = resolution;
    const seconds = durationSeconds(asset.duration);
    if (seconds != null) data.videoDuration = seconds;
  }

  return data;
}

/**
 * 结果上的 MediaObject 不存提示词和模型。生成当时的文案、模型、比例、分辨率、秒数
 * 写在资产上；节点结果里也会带上同一条秒数。查不到时秒数仍可用结果上的值，其余字段留空。
 */
export async function loadDetachedResultPrompt(
  assetId: string | undefined,
  kind: DetachedResultKind,
  fallback?: { duration?: number },
): Promise<DetachedResultNodeData> {
  const id = assetId?.trim();
  if (!id) return withFallbackDuration({}, kind, fallback?.duration);

  try {
    const asset = await getAsset(id);
    return withFallbackDuration(
      detachedResultNodeDataFromAsset(asset, kind),
      kind,
      fallback?.duration,
    );
  } catch {
    return withFallbackDuration({}, kind, fallback?.duration);
  }
}

/** 同一条展开结果在资产请求返回前只能拆一次。 */
export function expandedMediaIdentity(
  target: Pick<MediaObject, "url" | "assetId">,
): string {
  return target.assetId?.trim() || target.url;
}

/**
 * 从当前结果里去掉被拆出的那一条。主结果（下标 0）不参与拆出。
 * 资产请求返回前列表可能已经变过，找不到时返回 null，调用方不要再新建节点。
 */
export function withoutExpandedMediaObject(
  objects: MediaObject[],
  target: Pick<MediaObject, "url" | "assetId">,
): MediaObject[] | null {
  const targetId = target.assetId?.trim();
  const index = objects.findIndex((item, itemIndex) => {
    if (itemIndex === 0) return false;
    const itemId = item.assetId?.trim();
    if (targetId && itemId) return itemId === targetId;
    return item.url === target.url;
  });
  if (index < 0) return null;
  return objects.filter((_, itemIndex) => itemIndex !== index);
}

function withFallbackDuration(
  data: DetachedResultNodeData,
  kind: DetachedResultKind,
  duration: number | undefined,
): DetachedResultNodeData {
  if (kind !== "video" || data.videoDuration != null) return data;
  const seconds = durationSeconds(duration);
  if (seconds == null) return data;
  return { ...data, videoDuration: seconds };
}
