"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

/**
 * Seedance 2.0 满血版合规验证状态更新 Hook（Realtime / 页面恢复）
 */

import { useEffect, useMemo, useRef } from "react";
import type { Node } from "@xyflow/react";
import { getRealtimeSupabaseClient } from "@canvas/lib/supabase/realtime";
import { batchGetArkAssetStatus } from "@canvas/lib/api/ark-assets";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { useArkAssetStore } from "@canvas/stores/arkAssetStore";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";
import { toast } from "sonner";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { dispatchChangedNodeDataPatches } from "@canvas/lib/flow/toCanvasCommands";

interface UseArkAssetUpdatesOptions {
  userId: string | null;
  /** 团队画布时订阅团队广播（须为项目 owner_id，非侧栏 workspace） */
  teamId?: string | null;
  /** 与画布项目归属一致的请求 scope，供 batch-status 使用 */
  requestScope?: FlowProjectRequestScope;
  nodes: Node[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  isDataReady: boolean;
  projectId?: string;
  dispatchCommand?: (action: CanvasAction) => void;
}

/** 收集节点 result 中所有「有 assetId 且尚无 arkAssetUri」的资产 id */
export function collectPendingArkAssetIds(nodes: Node[]): string[] {
  const assetIds: string[] = [];
  const seen = new Set<string>();

  for (const node of nodes) {
    const result = node.data?.result as string | undefined;
    if (!result) continue;
    for (const item of parseMediaObjects(result)) {
      if (item?.assetId && !item.arkAssetUri && !seen.has(item.assetId)) {
        seen.add(item.assetId);
        assetIds.push(item.assetId);
      }
    }
  }

  return assetIds;
}

export function useArkAssetUpdates({
  userId,
  teamId,
  requestScope,
  nodes,
  setNodes,
  isDataReady,
  projectId,
  dispatchCommand,
}: UseArkAssetUpdatesOptions) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { setStatus, setStatuses, getStatus } = useArkAssetStore();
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
    return collectPendingArkAssetIds(nodes).slice().sort().join(",");
  }, [isDataReady, userId, nodes]);

  useEffect(() => {
    if (!isDataReady || !userId || !pendingAssetIdsKey) return;
    // 项目归属未就绪时不请求，避免回落到侧栏 workspace 的 X-Team-Id
    if (!requestScope) return;

    const assetIds = pendingAssetIdsKey.split(",").filter(Boolean);
    if (assetIds.length === 0) return;

    let cancelled = false;

    batchGetArkAssetStatus(assetIds, requestScope)
      .then(({ statuses }) => {
        if (cancelled) return;

        const entries = statuses
          .filter((s) => s.status !== "not_found")
          .map((s) => ({
            assetId: s.assetId,
            status: (s.status === "uploading" || s.status === "processing"
              ? "reviewing"
              : s.status) as "reviewing" | "approved" | "failed",
          }));

        if (entries.length > 0) {
          setStatuses(entries);
        }

        const approvedWithUri = statuses.filter(
          (s) => s.status === "approved" && s.arkAssetUri,
        );

        if (approvedWithUri.length > 0) {
          setNodes((currentNodes) => {
            const next = patchNodesWithArkUri(currentNodes, approvedWithUri);
            return applyPatchedNodes(currentNodes, next);
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn("[满血版合规验证] 批量恢复状态失败:", err);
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

    const supabase = getRealtimeSupabaseClient();

    const applyApproved = (assetId: string, uri: string, showToast: boolean) => {
      const alreadyApproved = getStatus(assetId) === "approved";
      setStatus(assetId, "approved");
      setNodes((currentNodes) => {
        const next = patchNodesWithArkUri(currentNodes, [{ assetId, arkAssetUri: uri }]);
        return applyPatchedNodes(currentNodes, next);
      });
      if (showToast && !alreadyApproved) {
        toast.success(tTools("compliance.ark.approved.tooltip"));
      }
    };

    const applyFailed = (assetId: string, showToast: boolean) => {
      const alreadyFailed = getStatus(assetId) === "failed";
      setStatus(assetId, "failed");
      if (showToast && !alreadyFailed) toast.error(tTools("compliance.ark.failed.tooltip"));
    };

    const bindBroadcast = (
      channel: ReturnType<typeof supabase.channel>,
      withToast: boolean,
    ) =>
      channel
        .on("broadcast", { event: "ark-asset-approved" }, (payload) => {
          const data = (payload.payload ?? payload) as {
            assetId: string;
            arkAssetUri: string;
          };
          if (data.assetId && data.arkAssetUri) {
            applyApproved(data.assetId, data.arkAssetUri, withToast);
          }
        })
        .on("broadcast", { event: "ark-asset-failed" }, (payload) => {
          const data = (payload.payload ?? payload) as {
            assetId: string;
            error?: string;
          };
          if (data.assetId) applyFailed(data.assetId, withToast);
        });

    const userChannel = bindBroadcast(
      supabase.channel(`ark_assets:${userId}`),
      true,
    ).on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "ark_assets",
      },
      (payload) => {
        const record = payload.new as {
          user_id: string;
          team_id: string | null;
          asset_id: string;
          status: string;
          ark_asset_uri: string | null;
        };

        // 本人记录，或本团队记录（队友发起）均可更新节点
        const isOwn = record.user_id === userId;
        const isTeam =
          !!teamId && !!record.team_id && record.team_id === teamId;
        if (!isOwn && !isTeam) return;

        const { asset_id: assetId, status, ark_asset_uri: uri } = record;

        if (status === "approved" && uri) {
          applyApproved(assetId, uri, false);
        } else if (status === "failed") {
          applyFailed(assetId, false);
        } else if (status === "processing" || status === "uploading") {
          setStatus(assetId, "reviewing");
        }
      },
    );

    userChannel.subscribe((subStatus) => {
      if (subStatus === "CHANNEL_ERROR") {
        console.warn("[满血版合规验证] Realtime 订阅异常:", subStatus);
      }
    });

    const teamChannel =
      teamId && teamId !== userId
        ? bindBroadcast(
            supabase.channel(`ark_assets:team:${teamId}`),
            // 团队通道：发起人已在 user 通道 toast，队友侧也提示一次
            true,
          ).subscribe((subStatus) => {
            if (subStatus === "CHANNEL_ERROR") {
              console.warn(
                "[满血版合规验证] 团队 Realtime 订阅异常:",
                subStatus,
              );
            }
          })
        : null;

    return () => {
      supabase.removeChannel(userChannel);
      if (teamChannel) supabase.removeChannel(teamChannel);
    };
  }, [userId, teamId, setNodes, setStatus, getStatus, tTools]);
}

function patchNodesWithArkUri(
  nodes: Node[],
  approvedItems: Array<{ assetId: string; arkAssetUri: string | null }>,
): Node[] {
  if (approvedItems.length === 0) return nodes;

  const uriMap = new Map<string, string>(
    approvedItems
      .filter(
        (item): item is { assetId: string; arkAssetUri: string } =>
          !!item.arkAssetUri,
      )
      .map((item) => [item.assetId, item.arkAssetUri]),
  );

  if (uriMap.size === 0) return nodes;

  let hasChanges = false;

  const updatedNodes = nodes.map((node) => {
    const result = node.data?.result as string | undefined;
    if (!result) return node;

    const items = parseMediaObjects(result);
    let changed = false;

    const patched = items.map((item) => {
      if (item.assetId && uriMap.has(item.assetId) && !item.arkAssetUri) {
        changed = true;
        return { ...item, arkAssetUri: uriMap.get(item.assetId) };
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
