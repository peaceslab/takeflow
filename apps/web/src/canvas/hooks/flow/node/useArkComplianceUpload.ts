"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

/**
 * Seedance 2.0 满血版合规验证（工具栏上传）Hook
 *
 * 状态计算与白云合规一致：只看 result[0]，避免多结果节点第一张通过后
 * 工具栏 / 标题栏仍停留在 idle。
 */

import { useMemo, useCallback } from "react";
import type { Node } from "@xyflow/react";
import { toast } from "sonner";
import {
  parseMediaObjects,
  serializeMediaResult,
} from "@canvas/lib/result-parser";
import { uploadArkAsset } from "@canvas/lib/api/ark-assets";
import { useArkAssetStore } from "@canvas/stores/arkAssetStore";
import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { dispatchChangedNodeDataPatches } from "@canvas/lib/flow/toCanvasCommands";
import {
  resolveArkComplianceButtonState,
  type ArkButtonState,
} from "./resolveArkComplianceButtonState";
export type { ArkButtonState };

interface UseArkComplianceUploadOptions {
  result?: string;
  /** 当前节点 id：已合规 URI 写回时按最新 nodes 状态 patch，避免闭包过期 result */
  nodeId: string;
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
}

interface UseArkComplianceUploadReturn {
  buttonState: ArkButtonState;
  toolbarItemId: ToolbarItemId | null;
  isLoading: boolean;
  isDisabled: boolean;
  triggerUpload: () => Promise<void>;
}

/** 将 arkAssetUri 写入 result 中对应 assetId 的项；无变更返回 null */
export function buildResultWithArkAssetUri(
  result: string | undefined,
  assetId: string,
  arkAssetUri: string,
): string | null {
  const items = parseMediaObjects(result);
  if (items.length === 0) return null;

  let changed = false;
  const patched = items.map((item) => {
    if (item.assetId === assetId && item.arkAssetUri !== arkAssetUri) {
      changed = true;
      return { ...item, arkAssetUri };
    }
    return item;
  });

  if (!changed) return null;
  return serializeMediaResult(patched);
}

/** 基于当前画布 nodes 写回指定节点的 arkAssetUri（避免过期 result 覆盖） */
export function patchNodeArkAssetUri(
  nodes: Node[],
  nodeId: string,
  assetId: string,
  arkAssetUri: string,
): Node[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const current = node.data?.result as string | undefined;
    const patched = buildResultWithArkAssetUri(current, assetId, arkAssetUri);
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

export function useArkComplianceUpload({
  result,
  nodeId,
  setNodes,
}: UseArkComplianceUploadOptions): UseArkComplianceUploadReturn {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { workflowSnippetScope, dispatchCommand, projectId } = useFlowContext();
  const setStatus = useArkAssetStore((s) => s.setStatus);
  const getStatus = useArkAssetStore((s) => s.getStatus);
  // 订阅 statusMap 变更，确保 Realtime / 上传后按钮与标题栏重算
  useArkAssetStore((s) => s.statusMap);

  const { buttonState, assetId } = resolveArkComplianceButtonState(
    result,
    getStatus,
  );

  const toolbarItemId: ToolbarItemId | null = (() => {
    switch (buttonState) {
      case "hidden":
        return null;
      case "approved":
        return "arkComplianceApproved";
      case "failed":
        return "arkComplianceFailed";
      default:
        return "arkComplianceUpload";
    }
  })();

  const isLoading = buttonState === "reviewing";
  const isDisabled = buttonState === "approved" || buttonState === "reviewing";

  const triggerUpload = useCallback(async () => {
    if (!assetId) return;
    if (isDisabled) return;
    // 项目归属未就绪时不发请求，避免回落到侧栏 workspace 的 X-Team-Id
    if (!workflowSnippetScope) {
      toast.info(tTools("toast.canvasInfoLoading"));
      return;
    }

    setStatus(assetId, "reviewing");

    try {
      const res = await uploadArkAsset(assetId, workflowSnippetScope);

      if (res.arkAssetUri) {
        setStatus(assetId, "approved");
        setNodes((nodes) => {
          const next = patchNodeArkAssetUri(nodes, nodeId, assetId, res.arkAssetUri!);
          if (dispatchCommand) {
            dispatchChangedNodeDataPatches(dispatchCommand, projectId, nodes, next);
          }
          // 必须返回 next：dispatchCommand 内部的 setState 是在本 updater 执行期间
          // 再次 setNodes，不保证赢；返回旧数组会让 URI 只落库不上画布。
          return next;
        });
        toast.success(tTools("compliance.ark.approved.tooltip"));
      } else if ("status" in res && res.status === "reviewing") {
        toast.info(tTools("toast.arkReviewing"));
      } else {
        toast.info(tTools("toast.arkSubmitted"));
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : tTools("toast.submitFailed");
      setStatus(assetId, "failed");
      const showViolation =
        msg === "满血版角色违规" ||
        msg === "官方版角色违规" ||
        msg.includes("素材审核") ||
        msg.includes("审核失败");
      toast.error(showViolation ? tTools("toast.arkViolation") : msg);
    }
  }, [assetId, dispatchCommand, isDisabled, nodeId, projectId, setNodes, setStatus, workflowSnippetScope, tTools]);

  return { buttonState, toolbarItemId, isLoading, isDisabled, triggerUpload };
}
