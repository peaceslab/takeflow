import { attachmentKindFromFile } from "@/lib/attachments";
import { createAsset, getAsset } from "@canvas/lib/api/assets";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import type { Asset, AssetFileType } from "@canvas/types/asset";

async function getImageDimensions(
  file: File,
): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("image/")) return null;
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** 上传的文件在资产库里的类型：图片/视频/音频，其余（pdf、docx、txt 等）统一归成 `file`。 */
export function assetFileTypeForUpload(file: File): AssetFileType {
  const kind = attachmentKindFromFile(file);
  if (kind === "image") return "image";
  if (kind === "video") return "video";
  if (kind === "audio") return "audio";
  return "file";
}

export function isUploadableAsAsset(file: File) {
  return attachmentKindFromFile(file) !== null;
}

/** 把本地文件上传到资产库，返回新建的资产记录。 */
export async function uploadLocalFileAsAsset(
  file: File,
  projectId: string | null | undefined,
): Promise<{
  assetId: string;
  previewUrl: string;
  width?: number;
  height?: number;
}> {
  const { url, headers, publicUrl } = await getOssUploadUrl(file.name, file.type);
  await uploadToOss(file, url, headers);

  let dimensions: { width: number; height: number } | null = null;
  try {
    dimensions = await getImageDimensions(file);
  } catch {
    dimensions = null;
  }

  const asset = await createAsset({
    file_name: file.name,
    oss_url: publicUrl,
    file_size: file.size,
    file_type: assetFileTypeForUpload(file),
    project_id: projectId && projectId !== "new" ? projectId : undefined,
    width: dimensions?.width,
    height: dimensions?.height,
    source_node_type: "uploadNode",
  });

  return {
    assetId: asset.id,
    previewUrl: publicUrl,
    width: dimensions?.width,
    height: dimensions?.height,
  };
}

/** 上传并取回完整资产记录，用于把刚上传的文件直接引用到对话里。 */
export async function uploadFileAndLoadAsset(
  file: File,
  projectId: string | null | undefined,
): Promise<Asset> {
  const uploaded = await uploadLocalFileAsAsset(file, projectId);
  return getAsset(uploaded.assetId);
}
