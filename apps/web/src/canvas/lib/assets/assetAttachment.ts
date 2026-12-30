import type { AttachmentKind, MessageAttachment } from "@/lib/types";
import type { Asset } from "@canvas/types/asset";
import { mimeForFileName } from "@canvas/lib/file-meta";

/** 资产在输入框标签里的 id 前缀，避免和画布节点 id、本地附件 id 撞。 */
export const ASSET_ATTACHMENT_PREFIX = "asset-";

export function assetAttachmentKind(asset: Pick<Asset, "file_type">): AttachmentKind {
  if (asset.file_type === "image") return "image";
  if (asset.file_type === "video") return "video";
  if (asset.file_type === "audio") return "audio";
  return "document";
}

export function isAssetAttachmentId(id: string) {
  return id.startsWith(ASSET_ATTACHMENT_PREFIX);
}

/** 资产库里的素材在 Agent 输入框里就是一个附件：图片/视频可直接预览，文件类走文档标签。 */
export function assetToAttachment(asset: Asset): MessageAttachment {
  return {
    id: `${ASSET_ATTACHMENT_PREFIX}${asset.id}`,
    kind: assetAttachmentKind(asset),
    name: asset.title || asset.file_name,
    mime: mimeForFileName(asset.file_name),
    dataUrl: asset.oss_url,
    remoteUrl: asset.oss_url,
  };
}
