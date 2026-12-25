"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools, canvasKnown } from "@canvas/lib/flow/canvasToolsI18n";

import { useEffect, useMemo, useState, useCallback, memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { NodeResizer, useReactFlow } from "@xyflow/react";
import { Square } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card } from "@canvas/components/ui/card";
import { NodeTitleBar } from "@canvas/components/flow/NodeTitleBar";
import { NodeToolbar, type ToolbarItemId } from "@canvas/components/flow/NodeToolbar";
import { GroupLayoutPicker } from "@canvas/components/flow/GroupLayoutPicker";
import { NodeBackgroundColorPicker } from "@canvas/components/flow/NodeBackgroundColorPicker";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import {
  WorkflowSnippetSaveDialog,
  type WorkflowSnippetExternalFormValues,
} from "@canvas/components/workflow-library/WorkflowSnippetSaveDialog";
import {
  createWorkflowSnippet,
  getWorkflowSnippetById,
  updateWorkflowSnippet,
} from "@canvas/lib/api/workflow-snippets";
import { exportGroupSnapshot } from "@canvas/lib/flow/grouping-export";
import {
  GROUP_BG_SURFACE_RGBA,
  resolveGroupBgToken,
} from "@canvas/lib/flow/groupColors";
import { cn } from "@canvas/lib/utils";
import {
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_POSITION_CLASS,
  FLOW_NODE_TOOLBAR_SHELL_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";

/** 与 `grouping.ts` 中 group 最小尺寸下限一致 */
const GROUP_NODE_MIN_WIDTH = 240;
const GROUP_NODE_MIN_HEIGHT = 160;

type GroupNodeData = {
  name?: string;
  /** 分组背景色 token（见 groupColors）；null 为默认 bg-card */
  bgColor?: string | null;
  linkedSnippetId?: string;
  linkedSnippetVersion?: number;
  linkedSnippetName?: string;
};

/** 同一 snippet 在同一页面内串行执行 update，避免并发乐观锁冲突 */
const snippetUpdateChains = new Map<string, Promise<unknown>>();

function enqueueSnippetUpdate<T>(sid: string, task: () => Promise<T>): Promise<T> {
  const prev = snippetUpdateChains.get(sid) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => task());
  snippetUpdateChains.set(sid, next);
  return next.finally(() => {
    if (snippetUpdateChains.get(sid) === next) {
      snippetUpdateChains.delete(sid);
    }
  }) as Promise<T>;
}

export const GroupNode = memo(function GroupNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const raw = data as GroupNodeData | undefined;
  const { updateNode, onUngroupNode, onLayoutGroupNodes, projectId, workflowSnippetScope, isReadOnly, groupRuns, onRequestGroupRun, onCancelGroupRun } = useFlowContext();
  const { getNodes, getEdges } = useReactFlow();
  const queryClient = useQueryClient();
  const selectedCount = useSelectedNodeCount();
  const followStyle = useCanvasNodeFollowStyle("bottom");
  const activeRun = groupRuns?.find((run) => run.groupId === id);
  const showSingle = selected && selectedCount === 1;

  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const [localName, setLocalName] = useState((raw?.name as string) || t("group.name"));
  const [isEditingName, setIsEditingName] = useState(false);

  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [workflowMode, setWorkflowMode] = useState<"create" | "update">("create");
  const [defaultCoverForCreate, setDefaultCoverForCreate] = useState<string | null>(
    null,
  );
  const [snippetFormSyncToken, setSnippetFormSyncToken] = useState(0);
  const [snippetFormSyncValues, setSnippetFormSyncValues] =
    useState<WorkflowSnippetExternalFormValues | null>(null);

  const linkedSnippetId = raw?.linkedSnippetId;
  const bgToken = resolveGroupBgToken((raw?.bgColor as string | null | undefined) ?? null);

  const displayName = isEditingName
    ? localName
    : (raw?.name as string) || localName;

  useEffect(() => {
    if (isEditingName) return;
    queueMicrotask(() => {
      setLocalName((raw?.name as string) || t("group.name"));
    });
  }, [raw?.name, isEditingName, t]);

  const handleWorkflowOpenChange = useCallback((open: boolean) => {
    setWorkflowOpen(open);
    if (!open) {
      setSnippetFormSyncToken(0);
      setSnippetFormSyncValues(null);
    }
  }, []);

  const toolbarItems = useMemo<ToolbarItemId[]>(() => {
    const wf: ToolbarItemId = linkedSnippetId ? "workflowUpdate" : "workflowCreate";
    const items: ToolbarItemId[] = ["groupBgColor", "groupLayout", wf, "ungroup"];
    if (!isReadOnly) items.splice(1, 0, "groupRun");
    return items;
  }, [isReadOnly, linkedSnippetId]);

  const openWorkflowDialog = useCallback(
    (mode: "create" | "update") => {
      if (mode === "create") {
        try {
          const { suggestedCoverUrl } = exportGroupSnapshot(
            id,
            getNodes(),
            getEdges(),
            projectId,
          );
          setDefaultCoverForCreate(suggestedCoverUrl);
        } catch (e) {
          const msg = e instanceof Error ? e.message : t("group.exportFailed");
          toast.error(msg);
          return;
        }
      }
      setWorkflowMode(mode);
      setWorkflowOpen(true);
    },
    [id, getNodes, getEdges, projectId, t],
  );

  const handleWorkflowSave = async (payload: {
    name: string;
    description: string | null;
    cover_url: string | null;
  }) => {
    const { snapshot } = exportGroupSnapshot(id, getNodes(), getEdges(), projectId);

    if (workflowMode === "create") {
      try {
        const res = await createWorkflowSnippet(
          {
            name: payload.name,
            description: payload.description,
            cover_url: payload.cover_url,
            snapshot,
          },
          workflowSnippetScope,
        );
        updateNode(id, {
          linkedSnippetId: res.id,
          linkedSnippetVersion: res.version,
          linkedSnippetName: res.name,
        });
        toast.success(t("group.created"));
        await queryClient.invalidateQueries({
          predicate: (q) =>
            Array.isArray(q.queryKey) && q.queryKey[0] === "workflow-snippets",
        });
      } catch (e) {
        const msg = canvasKnown(
          tTools,
          e instanceof Error ? e.message : String(e),
          [
            ["未找到分组节点", "toast.groupMissing"],
            ["分组内至少需要一个子节点才能保存为工作流", "toast.groupNeedChild"],
          ],
        );
        toast.error(msg || t("group.createFailed"));
        throw e;
      }
      return;
    }

    const sid = linkedSnippetId;
    if (!sid) {
      toast.error(t("group.unlinked"));
      throw new Error("missing snippet id");
    }

    return enqueueSnippetUpdate(sid, async () => {
      const isVersionConflictError = (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        return msg.includes("409") || msg.includes("\u7248\u672c\u51b2\u7a81");
      };

      const snippetReq = workflowSnippetScope;
      const doUpdateWithVersion = (version: number) =>
        updateWorkflowSnippet(
          sid,
          {
            version,
            name: payload.name,
            description: payload.description,
            cover_url: payload.cover_url,
            snapshot,
          },
          snippetReq,
        );

      let latest;
      try {
        latest = await getWorkflowSnippetById(sid, snippetReq);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        toast.error(msg || t("group.fetchFailed"));
        throw e;
      }

      let res: Awaited<ReturnType<typeof updateWorkflowSnippet>>;
      try {
        res = await doUpdateWithVersion(latest.version);
      } catch (e1) {
        if (!isVersionConflictError(e1)) {
          const msg = e1 instanceof Error ? e1.message : String(e1);
          toast.error(msg || t("group.updateFailed"));
          throw e1;
        }
        let fresh;
        try {
          fresh = await getWorkflowSnippetById(sid, snippetReq);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          toast.error(msg || t("group.fetchFailed"));
          throw e;
        }
        try {
          res = await doUpdateWithVersion(fresh.version);
        } catch (e2) {
          if (!isVersionConflictError(e2)) {
            const msg = e2 instanceof Error ? e2.message : String(e2);
            toast.error(msg || t("group.updateFailed"));
            throw e2;
          }
          let newest;
          try {
            newest = await getWorkflowSnippetById(sid, snippetReq);
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            toast.error(msg || t("group.fetchFailed"));
            throw e;
          }
          queryClient.setQueryData(["workflow-snippet-detail", sid], newest);
          setSnippetFormSyncValues({
            name: newest.name,
            description: newest.description,
            cover_url: newest.cover_url,
          });
          setSnippetFormSyncToken((t) => t + 1);
          toast(t("group.stale"));
          throw e2;
        }
      }

      updateNode(id, {
        linkedSnippetVersion: res.version,
        linkedSnippetName: res.name,
      });
      toast.success(t("group.updated"));
      await queryClient.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) && q.queryKey[0] === "workflow-snippets",
      });
    });
  };

  return (
    <div
      className={cn(
        "relative flex h-full w-full flex-col gap-3 overflow-visible",
        !selected ? "nopan" : "",
      )}
      style={{
        width: width ?? GROUP_NODE_MIN_WIDTH,
        minWidth: GROUP_NODE_MIN_WIDTH,
        height: height ?? GROUP_NODE_MIN_HEIGHT,
        minHeight: GROUP_NODE_MIN_HEIGHT,
      }}
    >
      <NodeResizer
        minWidth={GROUP_NODE_MIN_WIDTH}
        minHeight={GROUP_NODE_MIN_HEIGHT}
        isVisible={selected}
        lineClassName="border-2"
      />

      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={t("group.name")}
        status="idle"
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
      />

      <NodeToolbar
        selected={showSingle && !activeRun}
        items={toolbarItems}
        renderToolItem={(toolId) => {
          if (toolId === "groupLayout") {
            return (
              <GroupLayoutPicker
                onSelect={(layout) => onLayoutGroupNodes?.(id, layout)}
                triggerClassName={cn(
                  FLOW_NODE_TOOLBAR_BUTTON_BASE,
                  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
                )}
              />
            );
          }

          if (toolId !== "groupBgColor") return undefined;
          return (
            <NodeBackgroundColorPicker
              value={(raw?.bgColor as string | null | undefined) ?? null}
              onChange={(value) => updateNode(id, { bgColor: value })}
              triggerClassName={cn(
                FLOW_NODE_TOOLBAR_BUTTON_BASE,
                FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
              )}
            />
          );
        }}
        onItemClick={(itemId: ToolbarItemId) => {
          if (itemId === "ungroup") {
            onUngroupNode?.(id);
            return;
          }
          if (itemId === "groupRun") {
            onRequestGroupRun?.(id);
            return;
          }
          if (itemId === "workflowCreate") {
            openWorkflowDialog("create");
            return;
          }
          if (itemId === "workflowUpdate") {
            openWorkflowDialog("update");
          }
        }}
      />

      {activeRun ? (
        <div
          className={cn(FLOW_NODE_TOOLBAR_POSITION_CLASS, FLOW_NODE_TOOLBAR_SHELL_CLASS)}
          style={followStyle}
        >
          <span
            className="px-2 text-xs font-medium tabular-nums text-white/80"
            aria-label={t("group.running", { done: activeRun.completed, total: activeRun.total })}
          >
            {activeRun.completed}/{activeRun.total}
          </span>
          <button
            type="button"
            className={cn(
              FLOW_NODE_TOOLBAR_BUTTON_BASE,
              FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
            )}
            aria-label={t("group.cancelRun")}
            title={t("group.cancelRun")}
            onClick={(event) => {
              event.stopPropagation();
              onCancelGroupRun?.(id);
            }}
          >
            <Square className="size-3.5 fill-current" />
          </button>
        </div>
      ) : null}

      <WorkflowSnippetSaveDialog
        open={workflowOpen}
        onOpenChange={handleWorkflowOpenChange}
        mode={workflowMode}
        snippetId={workflowMode === "update" ? linkedSnippetId : undefined}
        groupDefaultName={displayName}
        defaultCoverUrl={defaultCoverForCreate}
        onSubmit={handleWorkflowSave}
        externalResetToken={snippetFormSyncToken}
        externalValues={snippetFormSyncValues}
        snippetRequestScope={workflowSnippetScope}
      />

      <div className="relative min-h-0 flex-1">
        <Card
          className={cn(
            "node-surface h-full w-full flex flex-col overflow-hidden border-2 p-0 transition-shadow duration-150",
            selected ? "shadow-lg border-white/40" : "border-white/20",
          )}
          style={
            bgToken
              ? { backgroundColor: GROUP_BG_SURFACE_RGBA[bgToken] }
              : undefined
          }
        />
      </div>
    </div>
  );
});
