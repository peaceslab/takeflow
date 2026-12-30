export interface Asset {
  id: string;
  user_id: string;
  task_id?: string | null;
  file_name: string;
  oss_url: string;
  file_size: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  file_type: string | null;
  title?: string | null;
  scope?: "personal" | "public";
  owner_type?: "user" | "team" | null;
  owner_id?: string | null;
  project_id?: string | null;
  ark_asset_uri?: string | null;
  source_node_type?:
    | "uploadNode"
    | "imageNode"
    | "videoNode"
    | "audioNode"
    | "processedImageNode"
    | "processedVideoNode"
    | "processedAudioNode"
    | null;
  prompt?: string | null;
  /** 与主后端 `slash_preset_id` 一致，拖入画布时恢复「/」指令 */
  slash_preset_id?: string | null;
  provider?: string | null;
  /** Seedance 2.5 样片 / 正片标记；普通素材为 null */
  draft_stage?: "draft" | "final" | null;
  generation_mode?:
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
  aspect_ratio?: string | null;
  resolution?: string | null;
  input_asset_ids?: string[] | null;
  /** `generated` 表示模型生成的结果 */
  origin?: string;
  node_id?: string;
  model_name?: string;
  generation_params?: {
    count?: number;
    quality?: string;
    duration?: number;
    hasSound?: boolean;
    referenceCount?: number;
    source?: "canvas" | "create";
  };
  tag?: {
    id: string;
    name: string;
  } | null;
  created_at: string;
  updated_at: string;
}

/** `file` 是文档类素材（pdf/docx/txt/md 等），没有封面和时长。 */
export type AssetFileType = "image" | "video" | "audio" | "file";
/** 数据库行 `assets.scope` */
export type AssetScope = "personal" | "public";
/** GET /assets?scope= 列表（含团队库 `team`，须团队上下文头） */
export type AssetListScope = "personal" | "public" | "team";

export interface AssetTag {
  id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface CreateAssetInput {
  file_name: string;
  oss_url: string;
  file_size: number;
  width?: number;
  height?: number;
  duration?: number;
  file_type?: AssetFileType;
}
