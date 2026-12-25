import { toast } from "sonner";
import { createAsset } from "@canvas/lib/api/assets";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { extractMediaMetadata } from "@canvas/lib/file-meta";
import { generateNodeId } from "@canvas/lib/id";
import type { UploadFilesAsCanvasNodesAdapters } from "@canvas/lib/flow/upload-files-as-nodes";

export function createCanvasMediaUploadAdapters(): UploadFilesAsCanvasNodesAdapters {
  return {
    generateNodeId,
    getOssUploadUrl,
    uploadToOss,
    createAsset,
    extractMediaMetadata,
    notifySuccess: (message) => {
      toast.success(message);
    },
    notifyError: (message) => {
      toast.error(message);
    },
  };
}
