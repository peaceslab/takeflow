"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

/**
 * Seedance 2.0 补贴版合规验证（工具栏上传）Hook
 */

import { useMemo, useCallback } from "react";
import type { Node } from "@xyflow/react";
import { toast } from "sonner";
import {
  parseMediaObjects,
  serializeMediaResult,
} from "@canvas/lib/result-parser";
import { uploadDawnloadAsset } from "@canvas/lib/api/dawnload-assets";
import { useDawnloadAssetStore } from "@canvas/stores/dawnloadAssetStore";
import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { dispatchChangedNodeDataPatches } from "@canvas/lib/flow/toCanvasCommands";
import {
  resolveDawnloadComplianceButtonState,
  type DawnloadButtonState,
} from "./resolveDawnloadComplianceButtonState";
export type { DawnloadButtonState };

interface UseDawnloadComplianceUploadOptions {
  result?: string;
  nodeId: string;
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
}

interface UseDawnloadComplianceUploadReturn {
  buttonState: DawnloadButtonState;
  toolbarItemId: ToolbarItemId | null;
  isLoading: boolean;
  isDisabled: boolean;
  triggerUpload: () => Promise<void>;
}

/** 将 dawnloadAssetUri 写入 result 中对应 assetId 的项；无变更返回 null */
export function buildResultWithDawnloadAssetUri(
  result: string | undefined,
  assetId: string,
  dawnloadAssetUri: string,
): string | null {
  const items = parseMediaObjects(result);
  if (items.length === 0) return null;

  let changed = false;
  const patched = items.map((item) => {
    if (item.assetId === assetId && item.dawnloadAssetUri !== dawnloadAssetUri) {
      changed = true;
      return { ...item, dawnloadAssetUri };
    }
    return item;
  });

  if (!changed) return null;
  return serializeMediaResult(patched);
}

/** 基于当前画布 nodes 写回指定节点的 dawnloadAssetUri */
export function patchNodeDawnloadAssetUri(
  nodes: Node[],
  nodeId: string,
  assetId: string,
  dawnloadAssetUri: string,
): Node[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const current = node.data?.result as string | undefined;
    const patched = buildResultWithDawnloadAssetUri(
      current,
      assetId,
      dawnloadAssetUri,
    );
    if (!patched) return node;
    changed = true;
    return {
      ...node,
      data: {
        ...node.data,
        result: patched,
      },
    };
  });
  return changed ? next : nodes;
}

export function useDawnloadComplianceUpload({
  result,
  nodeId,
  setNodes,
}: UseDawnloadComplianceUploadOptions): UseDawnloadComplianceUploadReturn {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { workflowSnippetScope, dispatchCommand, projectId } = useFlowContext();
  const setStatus = useDawnloadAssetStore((s) => s.setStatus);
  const getStatus = useDawnloadAssetStore((s) => s.getStatus);
  useDawnloadAssetStore((s) => s.byAssetId);

  const { buttonState, assetId } = resolveDawnloadComplianceButtonState(
    result,
    getStatus,
  );

  const toolbarItemId: ToolbarItemId | null = (() => {
    switch (buttonState) {
      case "hidden":
        return null;
      case "approved":
        return "dawnloadComplianceApproved";
      case "failed":
        return "dawnloadComplianceFailed";
      default:
        return "dawnloadComplianceUpload";
    }
  })();

  const isLoading = buttonState === "reviewing";
  const isDisabled = buttonState === "approved" || buttonState === "reviewing";

  const triggerUpload = useCallback(async () => {
    if (!assetId) return;
    if (isDisabled) return;
    if (!workflowSnippetScope) {
      toast.info(tTools("toast.canvasInfoLoading"));
      return;
    }

    setStatus(assetId, { status: "processing", dawnloadAssetUri: null });

    try {
      const res = await uploadDawnloadAsset(assetId, workflowSnippetScope);

      if (res.dawnloadAssetUri) {
        setStatus(assetId, {
          status: "approved",
          dawnloadAssetUri: res.dawnloadAssetUri,
        });
        setNodes((nodes) => {
          const next = patchNodeDawnloadAssetUri(
            nodes,
            nodeId,
            assetId,
            res.dawnloadAssetUri!,
          );
          if (dispatchCommand) {
            dispatchChangedNodeDataPatches(dispatchCommand, projectId, nodes, next);
          }
          // 必须返回 next：dispatchCommand 内部的 setState 是在本 updater 执行期间
          // 再次 setNodes，不保证赢；返回旧数组会让 URI 只落库不上画布。
          return next;
        });
        toast.success(tTools("compliance.dawnload.approved.tooltip"));
      } else if ("status" in res && res.status === "reviewing") {
        toast.info(tTools("toast.dawnloadReviewing"));
      } else {
        toast.info(tTools("toast.dawnloadSubmitted"));
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : tTools("toast.submitFailed");
      setStatus(assetId, { status: "failed", dawnloadAssetUri: null });
      const showViolation =
        msg.includes("违规") ||
        msg.includes("素材审核") ||
        msg.includes("审核失败") ||
        msg.includes("认证失败");
      toast.error(showViolation ? tTools("toast.dawnloadFailed") : msg);
    }
  }, [assetId, dispatchCommand, isDisabled, nodeId, projectId, setNodes, setStatus, workflowSnippetScope, tTools]);

  return { buttonState, toolbarItemId, isLoading, isDisabled, triggerUpload };
}
