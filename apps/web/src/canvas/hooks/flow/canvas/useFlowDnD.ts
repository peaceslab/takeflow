"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback } from "react";
import { toast } from "sonner";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import { resolveAssetFileType } from "@canvas/lib/file-meta";
import { createCanvasMediaUploadAdapters } from "@canvas/lib/flow/canvas-media-upload-adapters";
import { uploadFilesAsCanvasNodes } from "@canvas/lib/flow/upload-files-as-nodes";
import type { Node } from "@xyflow/react";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import {
  ASSET_DRAG_MIME,
  resolveAssetNodeType,
  type AssetDragPayload,
} from "@canvas/lib/flow/asset-dnd";
import { resolveSlashImageLabelFromPresetId } from "@canvas/lib/flow/slash-image-presets";
import { PROMPT_DRAG_MIME, parsePromptDragPayload } from "@canvas/lib/flow/prompt-dnd";
import { plainTextToRichTextDoc } from "@canvas/lib/flow/textNodeRichText";
import {
  WORKFLOW_SNIPPET_DRAG_MIME,
  type WorkflowSnippetDragPayload,
} from "@canvas/lib/flow/workflow-snippet-dnd";
import {
  NODE_DEFAULT_HEIGHT,
  type NodeType,
} from "@canvas/lib/flow/constants";
import { calculateNodeDimensionsByAspectRatio } from "@canvas/lib/flow/node-utils";

function parseAspectRatioValue(value?: string | null): number | null {
  if (!value) return null;
  const matched = value
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/);
  if (!matched) return null;
  const w = Number(matched[1]);
  const h = Number(matched[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

function logAssetDndDebug(label: string, payload: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "development") return;
  // 临时调试日志：用于定位资产拖拽尺寸计算
  console.log(`[asset-dnd] ${label}`, payload);
}

export type FlowDnDParams = {
  projectId: string;

  screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number };

  addNode: (
    nodeType: NodeType,
    position: { x: number; y: number },
    options?: { id?: string; data?: Record<string, unknown>; width?: number; height?: number },
  ) => void;

  setNodes: (updater: Node[] | ((prev: Node[]) => Node[])) => void;
  dispatchCommand?: (action: CanvasAction) => void;

  /** 工作流片段卡片拖入画布（松手点即 flow 锚点） */
  onDropWorkflowSnippet?: (
    snippetId: string,
    anchor: { x: number; y: number },
  ) => Promise<void> | void;
};

/**
 * Phase 4：拖拽/拖入收口
 * - dragOver / drop
 * - 资产拖拽 payload 解析并创建节点（含尺寸适配）
 * - 文件拖入创建 uploadNode 并上传 OSS，写回 asset/result
 *
 * 仅做编排迁移，不改变业务行为。
 */
export function useFlowDnD({
  projectId,
  screenToFlowPosition,
  addNode,
  setNodes,
  dispatchCommand,
  onDropWorkflowSnippet,
}: FlowDnDParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const handlePaneDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const types = e.dataTransfer.types
        ? Array.from(e.dataTransfer.types as unknown as string[])
        : [];
      const hasWorkflowSnippetDrag =
        Boolean(onDropWorkflowSnippet) &&
        types.includes(WORKFLOW_SNIPPET_DRAG_MIME);
      if (
        types.includes("Files") ||
        types.includes(ASSET_DRAG_MIME) ||
        types.includes(PROMPT_DRAG_MIME) ||
        hasWorkflowSnippetDrag
      ) {
        e.dataTransfer.dropEffect = "copy";
      }
    },
    [onDropWorkflowSnippet],
  );

  const handlePaneDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // 若拖放到节点上（如上传节点自身），不创建新节点，由节点自身处理
      const target = e.target as HTMLElement;
      if (target.closest?.(".react-flow__node")) return;

      const types = e.dataTransfer.types
        ? Array.from(e.dataTransfer.types as unknown as string[])
        : [];
      const hasWorkflowSnippetDrag =
        Boolean(onDropWorkflowSnippet) &&
        types.includes(WORKFLOW_SNIPPET_DRAG_MIME);

      if (hasWorkflowSnippetDrag) {
        const raw = e.dataTransfer.getData(WORKFLOW_SNIPPET_DRAG_MIME);
        let snippetId: string | null = null;
        if (raw) {
          try {
            const payload = JSON.parse(raw) as WorkflowSnippetDragPayload;
            if (payload?.snippetId && typeof payload.snippetId === "string") {
              snippetId = payload.snippetId;
            }
          } catch {
            // ignore
          }
        }
        if (!snippetId) {
          const plain = e.dataTransfer.getData("text/plain").trim();
          if (plain) snippetId = plain;
        }
        if (snippetId) {
          const dropFlowPos = screenToFlowPosition({
            x: e.clientX,
            y: e.clientY,
          });
          await onDropWorkflowSnippet!(snippetId, dropFlowPos);
          return;
        }
        return;
      }

      const promptPayload = parsePromptDragPayload(e.dataTransfer.getData(PROMPT_DRAG_MIME));
      if (promptPayload) {
        const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        addNode("textNode", position, {
          data: {
            ...(promptPayload.title ? { name: promptPayload.title.slice(0, 60) } : {}),
            result: promptPayload.prompt,
            richText: plainTextToRichTextDoc(promptPayload.prompt),
            status: "idle",
          },
        });
        return;
      }

      const assetPayloadRaw = e.dataTransfer.getData(ASSET_DRAG_MIME);
      if (assetPayloadRaw) {
        try {
          const payload = JSON.parse(assetPayloadRaw) as AssetDragPayload;
          if (payload?.assetId && payload?.url) {
            const position = screenToFlowPosition({
              x: e.clientX,
              y: e.clientY,
            });
            const nodeType = resolveAssetNodeType(payload);
            const mediaResult = serializeMediaResult([
              {
                url: payload.url,
                assetId: payload.assetId,
                ...(payload.arkAssetUri
                  ? { arkAssetUri: payload.arkAssetUri }
                  : {}),
              },
            ]);
            const ratioFromSize =
              payload.width &&
              payload.height &&
              payload.width > 0 &&
              payload.height > 0
                ? payload.width / payload.height
                : null;
            const ratioFromText = parseAspectRatioValue(payload.aspectRatio);
            const finalAspectRatio = ratioFromSize ?? ratioFromText;
            const shouldResizeByAspect =
              (nodeType === "imageNode" ||
                nodeType === "uploadNode" ||
                nodeType === "processedImageNode" ||
                nodeType === "processedVideoNode" ||
                nodeType === "videoNode") &&
              !!finalAspectRatio;
            const nodeDimensions =
              shouldResizeByAspect && finalAspectRatio
                ? calculateNodeDimensionsByAspectRatio(
                    finalAspectRatio,
                    NODE_DEFAULT_HEIGHT,
                  )
                : undefined;
            logAssetDndDebug("drop parsed", {
              assetId: payload.assetId,
              nodeType,
              fileType: payload.fileType,
              width: payload.width,
              height: payload.height,
              aspectRatioRaw: payload.aspectRatio,
              ratioFromSize,
              ratioFromText,
              finalAspectRatio,
              nodeDimensions,
            });

            const nodeData: Record<string, unknown> = {
              name: payload.title || payload.fileName || tTools("names.asset"),
              status: "completed",
              result: mediaResult,
              prompt: payload.prompt ?? "",
              provider: payload.provider ?? "",
            };

            if (nodeType === "imageNode" && payload.slashPresetId) {
              nodeData.slashPresetId = payload.slashPresetId;
              const slashLabel = resolveSlashImageLabelFromPresetId(
                payload.slashPresetId,
              );
              if (slashLabel) {
                nodeData.slashTagLabel = slashLabel;
              }
            }

            if (nodeType === "uploadNode") {
              nodeData.uploadedFileType = payload.fileType ?? "image";
            } else if (nodeType === "imageNode") {
              nodeData.aspectRatio = payload.aspectRatio ?? "";
              nodeData.resolution = payload.resolution ?? "";
              if (payload.imageCount) nodeData.imageCount = payload.imageCount;
              if (payload.quality) nodeData.quality = payload.quality;
            } else if (nodeType === "videoNode") {
              nodeData.videoMode = payload.generationMode ?? "";
              nodeData.videoAspectRatio = payload.aspectRatio ?? "";
              nodeData.videoResolution = payload.resolution ?? "";
              if (payload.duration) nodeData.videoDuration = payload.duration;
              if (typeof payload.hasSound === "boolean") nodeData.hasSound = payload.hasSound;
            } else if (nodeType === "audioNode") {
              nodeData.audioMode = payload.generationMode ?? "";
            }

            addNode(nodeType, position, {
              data: nodeData,
              width: nodeDimensions?.width,
              height: nodeDimensions?.height,
            });

            logAssetDndDebug("node created", {
              assetId: payload.assetId,
              nodeType,
              createdWidth: nodeDimensions?.width,
              createdHeight: nodeDimensions?.height,
            });

            toast.success(tTools("toast.assetAdded"));
            return;
          }
        } catch {
          // ignore malformed payload and continue to file-drop flow
        }
      }

      const files = Array.from(e.dataTransfer.files).filter((f) =>
        Boolean(resolveAssetFileType(f)),
      );
      if (files.length === 0) return;

      const position = screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });

      await uploadFilesAsCanvasNodes(files, position, {
        projectId,
        addNode,
        setNodes,
        dispatchCommand,
        adapters: createCanvasMediaUploadAdapters(),
        t: tTools,
      });
    },
    [
      projectId,
      screenToFlowPosition,
      addNode,
      setNodes,
      dispatchCommand,
      onDropWorkflowSnippet,
    tTools],
  );

  return { handlePaneDragOver, handlePaneDrop };
}

