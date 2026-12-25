import type { Node } from "@xyflow/react";
import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { dispatchNodeDataPatch } from "@canvas/lib/flow/toCanvasCommands";
import {
  extractMediaMetadata,
  fileNameWithoutExtension,
  MAX_UPLOAD_FILE_SIZE,
  resolveAssetFileType,
  resolveUploadContentType,
} from "@canvas/lib/file-meta";
import type { NodeType } from "@canvas/lib/flow/constants";

const STAGGER_STEP = 40;

export type UploadFilesAsCanvasNodesAdapters = {
  generateNodeId: () => string;
  getOssUploadUrl: (
    fileName: string,
    contentType: string,
  ) => Promise<{
    url: string;
    headers: Record<string, string>;
    publicUrl: string;
  }>;
  uploadToOss: (
    file: File,
    url: string,
    headers: Record<string, string>,
  ) => Promise<unknown>;
  createAsset: (data: {
    file_name: string;
    oss_url: string;
    file_size: number;
    file_type: "image" | "video" | "audio";
    project_id?: string;
    width?: number;
    height?: number;
    duration?: number;
    source_node_type: "uploadNode";
  }) => Promise<{ id: string }>;
  extractMediaMetadata: typeof extractMediaMetadata;
  notifySuccess: (message: string) => void;
  notifyError: (message: string) => void;
};

export type UploadFilesAsCanvasNodesOptions = {
  projectId: string;
  addNode: (
    nodeType: NodeType,
    position: { x: number; y: number },
    options?: { id?: string; data?: Record<string, unknown>; width?: number; height?: number },
  ) => void;
  setNodes: (updater: Node[] | ((prev: Node[]) => Node[])) => void;
  dispatchCommand?: (action: CanvasAction) => void;
  adapters: UploadFilesAsCanvasNodesAdapters;
  t?: CanvasToolsT;
};

/**
 * 每个媒体文件创建一个 uploadNode 并上传，与画布拖入文件同一套落点/状态。
 */
export async function uploadFilesAsCanvasNodes(
  files: File[],
  position: { x: number; y: number },
  options: UploadFilesAsCanvasNodesOptions,
): Promise<void> {
  const { projectId, addNode, setNodes, dispatchCommand, adapters, t } = options;

  const patchUploadNode = (nodeId: string, data: Record<string, unknown>) => {
    if (dispatchCommand) {
      dispatchNodeDataPatch(dispatchCommand, projectId, nodeId, data);
      return;
    }
    setNodes((nds: Node[]) =>
      nds.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          data: {
            ...(n.data ?? {}),
            ...data,
          },
        };
      }),
    );
  };

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const fileType = resolveAssetFileType(file);
    if (!fileType) {
      adapters.notifyError(
        canvasText(t, "toast.uploadSkippedType", `文件 ${file.name} 类型不支持，已跳过`, {
          name: file.name,
        }),
      );
      continue;
    }

    if (file.size > MAX_UPLOAD_FILE_SIZE) {
      adapters.notifyError(
        canvasText(
          t,
          "toast.uploadSkippedSize",
          `文件 ${file.name} 超过 ${MAX_UPLOAD_FILE_SIZE / 1024 / 1024}MB，已跳过`,
          { name: file.name, size: MAX_UPLOAD_FILE_SIZE / 1024 / 1024 },
        ),
      );
      continue;
    }

    const nodeId = adapters.generateNodeId();
    const nodePosition = {
      x: position.x + i * STAGGER_STEP,
      y: position.y + i * STAGGER_STEP,
    };

    addNode("uploadNode", nodePosition, {
      id: nodeId,
      data: { status: "pending", uploadedFileType: fileType },
    });

    try {
      const { url, headers, publicUrl } = await adapters.getOssUploadUrl(
        file.name,
        resolveUploadContentType(file),
      );
      await adapters.uploadToOss(file, url, headers);

      let metadata: {
        width?: number;
        height?: number;
        duration?: number;
      } | null = null;
      try {
        metadata = await adapters.extractMediaMetadata(file, fileType);
      } catch {
        // ignore
      }

      const asset = await adapters.createAsset({
        file_name: file.name,
        oss_url: publicUrl,
        file_size: file.size,
        file_type: fileType,
        project_id: projectId !== "new" ? projectId : undefined,
        width: metadata?.width,
        height: metadata?.height,
        duration:
          typeof metadata?.duration === "number" &&
          Number.isFinite(metadata.duration)
            ? Math.max(1, Math.round(metadata.duration))
            : undefined,
        source_node_type: "uploadNode",
      });

      const newResult = serializeMediaResult([
        { url: publicUrl, assetId: asset.id },
      ]);

      const uploadedName = fileNameWithoutExtension(file.name);
      patchUploadNode(nodeId, {
        result: newResult,
        status: "completed",
        uploadedFileType: fileType,
        ...(uploadedName ? { name: uploadedName } : {}),
      });

      adapters.notifySuccess(
        canvasText(t, "toast.uploadOk", `${file.name} 已上传`, { name: file.name }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : canvasText(t, "toast.uploadFailed", "上传失败，请重试");
      adapters.notifyError(msg);
      patchUploadNode(nodeId, {
        status: "failed",
        error: msg,
      });
    }
  }
}
