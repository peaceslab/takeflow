import type { NodeType } from "@canvas/lib/flow/constants";
import type { Asset, AssetFileType } from "@canvas/types/asset";

export const ASSET_DRAG_MIME = "application/x-china-digital-asset";

export interface AssetDragPayload {
  assetId: string;
  fileName: string;
  title?: string | null;
  url: string;
  fileType?: AssetFileType | null;
  width?: number | null;
  height?: number | null;
  /** 真人/虚拟合规通过后的 asset:// URI；拖入画布时写入节点 result */
  arkAssetUri?: string | null;
  sourceNodeType?:
    | "uploadNode"
    | "imageNode"
    | "videoNode"
    | "audioNode"
    | "processedImageNode"
    | "processedVideoNode"
    | "processedAudioNode"
    | null;
  prompt?: string | null;
  slashPresetId?: string | null;
  provider?: string | null;
  generationMode?:
    | "text-to-image"
    | "image-to-image"
    | "text-to-video"
    | "image-to-video"
    | "multi-image-reference"
    | "video-to-video"
    | "video-edit"
    | "video-extend"
    | "subtitle-erase"
    | "text-to-audio"
    | "voice-clone"
    | null;
  aspectRatio?: string | null;
  resolution?: string | null;
  imageCount?: number | null;
  quality?: string | null;
  duration?: number | null;
  hasSound?: boolean | null;
}

export function assetDragPayload(asset: Asset): AssetDragPayload {
  const params = asset.generation_params;
  return {
    assetId: asset.id,
    fileName: asset.file_name,
    title: asset.title ?? null,
    url: asset.oss_url,
    fileType: (asset.file_type as AssetFileType | null) ?? null,
    width: asset.width ?? null,
    height: asset.height ?? null,
    arkAssetUri: asset.ark_asset_uri ?? null,
    sourceNodeType: asset.source_node_type ?? null,
    prompt: asset.prompt ?? null,
    slashPresetId: asset.slash_preset_id ?? null,
    provider: asset.provider ?? null,
    generationMode: asset.generation_mode ?? null,
    aspectRatio: asset.aspect_ratio ?? null,
    resolution: asset.resolution ?? null,
    imageCount: params?.count ?? null,
    quality: params?.quality ?? null,
    duration: params?.duration ?? null,
    hasSound: params?.hasSound ?? null,
  };
}

export function resolveAssetNodeType(payload: AssetDragPayload): NodeType {
  if (payload.sourceNodeType) {
    return payload.sourceNodeType;
  }
  if (payload.fileType === "video") return "videoNode";
  if (payload.fileType === "audio") return "audioNode";
  return "uploadNode";
}
