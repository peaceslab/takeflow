"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

/**
 * Seedance 2.0 补贴版合规验证状态更新 Hook（Realtime / 页面恢复）
 */

import { useEffect, useMemo, useRef } from "react";
import type { Node } from "@xyflow/react";
import { getRealtimeSupabaseClient } from "@canvas/lib/supabase/realtime";
import { batchGetDawnloadAssetStatus } from "@canvas/lib/api/dawnload-assets";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { useDawnloadAssetStore } from "@canvas/stores/dawnloadAssetStore";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";
import { toast } from "sonner";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { dispatchChangedNodeDataPatches } from "@canvas/lib/flow/toCanvasCommands";

interface UseDawnloadAssetUpdatesOptions {
  userId: string | null;
  teamId?: string | null;
  requestScope?: FlowProjectRequestScope;
  nodes: Node[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  isDataReady: boolean;
  projectId?: string;
  dispatchCommand?: (action: CanvasAction) => void;
}

const BATCH_STATUS_LIMIT = 100;

/** 收集节点 result 中所有「有 assetId 且尚无 dawnloadAssetUri」的资产 id */
export function collectPendingDawnloadAssetIds(nodes: Node[]): string[] {
  const assetIds: string[] = [];
  const seen = new Set<string>();

  for (const node of nodes) {
    const result = node.data?.result as string | undefined;
    if (!result) continue;
    for (const item of parseMediaObjects(result)) {
      if (item?.assetId && !item.dawnloadAssetUri && !seen.has(item.assetId)) {
        seen.add(item.assetId);
        assetIds.push(item.assetId);
      }
    }
  }

  return assetIds;
}

export function useDawnloadAssetUpdates({
  userId,
  teamId,
  requestScope,
  nodes,
  setNodes,
  isDataReady,
  projectId,
  dispatchCommand,
}: UseDawnloadAssetUpdatesOptions) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { setStatus, setStatuses, getStatus } = useDawnloadAssetStore();
  const dispatchCommandRef = useRef(dispatchCommand);
  const projectIdRef = useRef(projectId);
  /* eslint-disable react-hooks/refs -- latest-value refs for realtime callbacks */
  dispatchCommandRef.current = dispatchCommand;
  projectIdRef.current = projectId;
  /* eslint-enable react-hooks/refs */

  const applyPatchedNodes = (currentNodes: Node[], nextNodes: Node[]) => {
    const dispatch = dispatchCommandRef.current;
    const pid = projectIdRef.current;
    if (dispatch && pid) {
      dispatchChangedNodeDataPatches(dispatch, pid, currentNodes, nextNodes);
      return nextNodes;
    }
    return nextNodes;
  };

  const pendingAssetIdsKey = useMemo(() => {
    if (!isDataReady || !userId || nodes.length === 0) return "";
    return collectPendingDawnloadAssetIds(nodes).slice().sort().join(",");
  }, [isDataReady, userId, nodes]);

  useEffect(() => {
    if (!isDataReady || !userId || !pendingAssetIdsKey) return;
    if (!requestScope) return;

    const assetIds = pendingAssetIdsKey.split(",").filter(Boolean);
    if (assetIds.length === 0) return;

    let cancelled = false;

    batchGetDawnloadAssetStatus(assetIds, requestScope)
      .then(({ statuses }) => {
        if (cancelled) return;

        const entries = statuses
          .filter((s) => s.status !== "not_found")
          .map((s) => ({
            assetId: s.assetId,
            status: (s.status === "uploading" || s.status === "processing"
              ? s.status
              : s.status) as "uploading" | "processing" | "approved" | "failed",
            dawnloadAssetUri: s.dawnloadAssetUri,
          }));

        if (entries.length > 0) {
          setStatuses(entries);
        }

        const approvedWithUri = statuses.filter(
          (s) => s.status === "approved" && s.dawnloadAssetUri,
        );

        if (approvedWithUri.length > 0) {
          setNodes((currentNodes) => {
            const next = patchNodesWithDawnloadUri(currentNodes, approvedWithUri);
            return applyPatchedNodes(currentNodes, next);
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn("[补贴版合规验证] 批量恢复状态失败:", err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isDataReady,
    userId,
    pendingAssetIdsKey,
    requestScope,
    setNodes,
    setStatuses,
  ]);

  useEffect(() => {
    if (!userId) return;
    if (!requestScope) return;

    const supabase = getRealtimeSupabaseClient();

    const refetchStatus = async (assetId: string, withToast: boolean) => {
      try {
        const { statuses } = await batchGetDawnloadAssetStatus([assetId], requestScope);
        const row = statuses.find((s) => s.assetId === assetId);
        if (!row || row.status === "not_found") return;

        if (row.status === "approved" && row.dawnloadAssetUri) {
          const alreadyApproved = getStatus(assetId)?.status === "approved";
          setStatus(assetId, {
            status: "approved",
            dawnloadAssetUri: row.dawnloadAssetUri,
          });
          setNodes((currentNodes) => {
            const next = patchNodesWithDawnloadUri(currentNodes, [
              { assetId, dawnloadAssetUri: row.dawnloadAssetUri },
            ]);
            return applyPatchedNodes(currentNodes, next);
          });
          if (withToast && !alreadyApproved) {
            toast.success(tTools("compliance.dawnload.approved.tooltip"));
          }
          return;
        }

        if (row.status === "failed") {
          const alreadyFailed = getStatus(assetId)?.status === "failed";
          setStatus(assetId, { status: "failed", dawnloadAssetUri: null });
          if (withToast && !alreadyFailed) {
            toast.error(tTools("compliance.dawnload.failed.tooltip"));
          }
          return;
        }

        if (row.status === "processing" || row.status === "uploading") {
          setStatus(assetId, {
            status: row.status as "processing" | "uploading",
            dawnloadAssetUri: null,
          });
        }
      } catch (err) {
        console.warn("[补贴版合规验证] 广播后拉取状态失败:", err);
      }
    };

    const bindBroadcast = (
      channel: ReturnType<typeof supabase.channel>,
      withToast: boolean,
    ) =>
      channel
        .on("broadcast", { event: "dawnload-asset-approved" }, (payload) => {
          const data = (payload.payload ?? payload) as { assetId?: string };
          if (data.assetId) void refetchStatus(data.assetId, withToast);
        })
        .on("broadcast", { event: "dawnload-asset-failed" }, (payload) => {
          const data = (payload.payload ?? payload) as { assetId?: string };
          if (data.assetId) void refetchStatus(data.assetId, withToast);
        });

    const userChannel = bindBroadcast(
      supabase.channel(`dawnload_assets:${userId}`),
      true,
    ).on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "dawnload_assets",
      },
      (payload) => {
        const record = payload.new as {
          user_id: string;
          team_id: string | null;
          asset_id: string;
          status: string;
        };

        const isOwn = record.user_id === userId;
        const isTeam =
          !!teamId && !!record.team_id && record.team_id === teamId;
        if (!isOwn && !isTeam) return;
        // 不信任 Realtime 行内 URI；经 ACL batch-status 拉取
        if (record.asset_id) void refetchStatus(record.asset_id, false);
      },
    );

    userChannel.subscribe((subStatus) => {
      if (subStatus === "CHANNEL_ERROR") {
        console.warn("[补贴版合规验证] Realtime 订阅异常:", subStatus);
      }
    });

    const teamChannel =
      teamId && teamId !== userId
        ? bindBroadcast(
            supabase.channel(`dawnload_assets:team:${teamId}`),
            true,
          ).subscribe((subStatus) => {
            if (subStatus === "CHANNEL_ERROR") {
              console.warn(
                "[补贴版合规验证] 团队 Realtime 订阅异常:",
                subStatus,
              );
            }
          })
        : null;

    return () => {
      supabase.removeChannel(userChannel);
      if (teamChannel) supabase.removeChannel(teamChannel);
    };
  }, [userId, teamId, requestScope, setNodes, setStatus, getStatus, tTools]);
}

function patchNodesWithDawnloadUri(
  nodes: Node[],
  approvedItems: Array<{ assetId: string; dawnloadAssetUri: string | null }>,
): Node[] {
  if (approvedItems.length === 0) return nodes;

  const uriMap = new Map<string, string>(
    approvedItems
      .filter(
        (item): item is { assetId: string; dawnloadAssetUri: string } =>
          !!item.dawnloadAssetUri,
      )
      .map((item) => [item.assetId, item.dawnloadAssetUri]),
  );

  if (uriMap.size === 0) return nodes;

  let hasChanges = false;

  const updatedNodes = nodes.map((node) => {
    const result = node.data?.result as string | undefined;
    if (!result) return node;

    const items = parseMediaObjects(result);
    let changed = false;

    const patched = items.map((item) => {
      if (item.assetId && uriMap.has(item.assetId) && !item.dawnloadAssetUri) {
        changed = true;
        return { ...item, dawnloadAssetUri: uriMap.get(item.assetId) };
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

export { BATCH_STATUS_LIMIT };
