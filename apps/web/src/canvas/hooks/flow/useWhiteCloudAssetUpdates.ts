"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

/**
 * Seedance 2.0 满血版合规验证状态更新 Hook（Realtime / 页面恢复）
 *
 * 1. 订阅 Supabase Postgres Changes（whitecloud_assets 表 UPDATE）
 *    作为可靠的主要通知来源
 * 2. 页面加载时批量查询待处理资产状态，恢复 store
 * 3. 审核通过后更新对应节点的 result[].whiteCloudAssetUri
 *    并发送 patch_node 持久化（不再依赖 autosave）
 */

import { useLayoutEffect, useMemo, useEffect, useRef } from "react";
import type { Node } from "@xyflow/react";
import { getRealtimeSupabaseClient } from "@canvas/lib/supabase/realtime";
import { batchGetWhiteCloudAssetStatus } from "@canvas/lib/api/whitecloud-assets";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { useWhiteCloudAssetStore } from "@canvas/stores/whiteCloudAssetStore";
import { toast } from "sonner";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { dispatchChangedNodeDataPatches } from "@canvas/lib/flow/toCanvasCommands";

interface UseWhiteCloudAssetUpdatesOptions {
  userId: string | null;
  nodes: Node[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  isDataReady: boolean;
  projectId?: string;
  dispatchCommand?: (action: CanvasAction) => void;
}

export function useWhiteCloudAssetUpdates({
  userId,
  nodes,
  setNodes,
  isDataReady,
  projectId,
  dispatchCommand,
}: UseWhiteCloudAssetUpdatesOptions) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { setStatus, setStatuses, getStatus } = useWhiteCloudAssetStore();
  const dispatchCommandRef = useRef(dispatchCommand);
  const projectIdRef = useRef(projectId);
  useLayoutEffect(() => {
    dispatchCommandRef.current = dispatchCommand;
  }, [dispatchCommand]);
  useLayoutEffect(() => {
    projectIdRef.current = projectId;
  }, [projectId]);

  const applyPatchedNodes = (currentNodes: Node[], nextNodes: Node[]) => {
    const dispatch = dispatchCommandRef.current;
    const pid = projectIdRef.current;
    if (dispatch && pid) {
      dispatchChangedNodeDataPatches(dispatch, pid, currentNodes, nextNodes);
      return nextNodes;
    }
    return nextNodes;
  };

  // ── 1. 页面加载时批量恢复状态 ──────────────────────────────────────────────
  useEffect(() => {
    if (!isDataReady || !userId || nodes.length === 0) return;

    // 收集所有节点 result[0] 中有 assetId 但无 whiteCloudAssetUri 的项
    const assetIds: string[] = [];
    for (const node of nodes) {
      const result = node.data?.result as string | undefined;
      if (!result) continue;
      const items = parseMediaObjects(result);
      const first = items[0];
      if (first?.assetId && !first.whiteCloudAssetUri) {
        assetIds.push(first.assetId);
      }
    }

    if (assetIds.length === 0) return;

    batchGetWhiteCloudAssetStatus(assetIds)
      .then(({ statuses }) => {
        const entries = statuses
          .filter((s) => s.status !== "not_found")
          .map((s) => ({
            assetId: s.assetId,
            // uploading 在前端等同 reviewing（都展示 loading 状态）
            status: (s.status === "uploading" ? "reviewing" : s.status) as
              | "reviewing"
              | "approved"
              | "failed",
          }));

        if (entries.length > 0) {
          setStatuses(entries);
        }

        // 对于已 approved 但 result 中还没有写入 URI 的，立即更新内存节点
        const approvedWithUri = statuses.filter(
          (s) => s.status === "approved" && s.whiteCloudAssetUri,
        );

        if (approvedWithUri.length > 0) {
          setNodes((currentNodes) => {
            const next = patchNodesWithWhiteCloudUri(currentNodes, approvedWithUri);
            return applyPatchedNodes(currentNodes, next);
          });
        }
      })
      .catch((err) => {
        console.warn("[合规验证] 批量恢复状态失败:", err);
      });

    // 仅在 isDataReady 首次变为 true 时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDataReady, userId]);

  // ── 2. Broadcast 订阅（主要通知，与任务广播机制一致） ──────────────────────
  useEffect(() => {
    if (!userId) return;

    const supabase = getRealtimeSupabaseClient();

    // 更新 store + 节点内存 + 可选 toast
    // 用 getStatus() 做去重：同一事件被多条订阅重复触发时（StrictMode 双挂载），
    // 第一次回调已将状态置为 approved/failed，第二次回调可感知并跳过 toast
    const applyApproved = (assetId: string, uri: string, showToast: boolean) => {
      const alreadyApproved = getStatus(assetId) === "approved";
      setStatus(assetId, "approved");
      setNodes((currentNodes) => {
        const next = patchNodesWithWhiteCloudUri(currentNodes, [
          { assetId, whiteCloudAssetUri: uri },
        ]);
        return applyPatchedNodes(currentNodes, next);
      });
      if (showToast && !alreadyApproved) {
        toast.success(tTools("toast.roleReady"));
      }
    };

    const applyFailed = (assetId: string, showToast: boolean) => {
      const alreadyFailed = getStatus(assetId) === "failed";
      setStatus(assetId, "failed");
      if (showToast && !alreadyFailed) toast.error(tTools("toast.roleViolation"));
    };

    const channel = supabase
      .channel(`whitecloud_assets:${userId}`)
      // ── 主通道：Broadcast（快速，显示 toast） ──────────────────────────────
      .on("broadcast", { event: "whitecloud-asset-approved" }, (payload) => {
        const data = (payload.payload ?? payload) as {
          assetId: string;
          whiteCloudAssetUri: string;
        };
        if (data.assetId && data.whiteCloudAssetUri)
          applyApproved(data.assetId, data.whiteCloudAssetUri, true);
      })
      .on("broadcast", { event: "whitecloud-asset-failed" }, (payload) => {
        const data = (payload.payload ?? payload) as {
          assetId: string;
          error?: string;
        };
        if (data.assetId) applyFailed(data.assetId, true);
      })
      // ── 兜底：Postgres Changes（不显示 toast，避免与 Broadcast 重复） ─────
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "whitecloud_assets",
          // 不加 filter：service_role 写入时 JWT-based filter 不可靠
        },
        (payload) => {
          const record = payload.new as {
            user_id: string;
            asset_id: string;
            status: string;
            whitecloud_asset_uri: string | null;
            error_message: string | null;
          };

          if (record.user_id !== userId) return;

          const {
            asset_id: assetId,
            status,
            whitecloud_asset_uri: uri,
          } = record;

          if (status === "approved" && uri) {
            applyApproved(assetId, uri, false);
          } else if (status === "failed") {
            applyFailed(assetId, false);
          } else if (status === "reviewing" || status === "uploading") {
            setStatus(assetId, "reviewing");
          }
        },
      )
      .subscribe((subStatus) => {
        if (subStatus === "CHANNEL_ERROR") {
          console.warn("[合规验证] Realtime 订阅异常:", subStatus);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, setNodes, setStatus, getStatus, tTools]);
}

/**
 * 将审核通过的 whiteCloudAssetUri 写入对应节点的 result[].whiteCloudAssetUri
 * 返回新的 nodes 数组（不可变更新）
 */
function patchNodesWithWhiteCloudUri(
  nodes: Node[],
  approvedItems: Array<{ assetId: string; whiteCloudAssetUri: string | null }>,
): Node[] {
  if (approvedItems.length === 0) return nodes;

  const uriMap = new Map<string, string>(
    approvedItems
      .filter(
        (item): item is { assetId: string; whiteCloudAssetUri: string } =>
          !!item.whiteCloudAssetUri,
      )
      .map((item) => [item.assetId, item.whiteCloudAssetUri]),
  );

  if (uriMap.size === 0) return nodes;

  let hasChanges = false;

  const updatedNodes = nodes.map((node) => {
    const result = node.data?.result as string | undefined;
    if (!result) return node;

    const items = parseMediaObjects(result);
    let changed = false;

    const patched = items.map((item) => {
      if (
        item.assetId &&
        uriMap.has(item.assetId) &&
        !item.whiteCloudAssetUri
      ) {
        changed = true;
        return { ...item, whiteCloudAssetUri: uriMap.get(item.assetId) };
      }
      return item;
    });

    if (!changed) return node;

    hasChanges = true;
    return {
      ...node,
      data: {
        ...node.data,
        result: serializeMediaResult(patched),
      },
    };
  });

  return hasChanges ? updatedNodes : nodes;
}
