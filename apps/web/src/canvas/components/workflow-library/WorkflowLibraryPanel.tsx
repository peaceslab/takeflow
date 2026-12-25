"use client";

import { useTranslations } from "next-intl";
import { useCallback, type ReactNode } from "react";
import { PopoverContent } from "@canvas/components/ui/popover";
import { Button } from "@canvas/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@canvas/components/ui/empty";
import { Loader2, Workflow } from "lucide-react";
import { useWorkflowSnippetsList } from "@canvas/hooks/api/useWorkflowSnippets";
import type { WorkflowSnippetScope } from "@canvas/types/workflowSnippet";
import { WorkflowSnippetCard } from "./WorkflowSnippetCard";
import { cn } from "@canvas/lib/utils";
import {
  WORKFLOW_PANEL_SCROLL_HEIGHT_PX,
  PANEL_WIDTH_CLASSNAME,
} from "@canvas/components/flow/canvas/panel.constants";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";

function WorkflowListScrollShell({ children }: { children: ReactNode }) {
  const onScroll: React.UIEventHandler<HTMLDivElement> = useCallback(() => {
    // 预留：滚动加载更多（IntersectionObserver / 分页）
  }, []);

  return (
    <div
      className="shrink min-h-0 overflow-y-auto pr-1"
      style={{ height: WORKFLOW_PANEL_SCROLL_HEIGHT_PX }}
      onScroll={onScroll}
    >
      {children}
      <div
        className="hidden h-8 w-full shrink-0"
        aria-hidden
        data-workflow-load-more-placeholder
      />
    </div>
  );
}

function SnippetListPanel({
  scope,
  enabled,
  onInsertToCanvas,
  insertingSnippetId,
  requestScope,
}: {
  scope: WorkflowSnippetScope;
  enabled: boolean;
  onInsertToCanvas?: (snippetId: string) => void | Promise<void>;
  insertingSnippetId?: string | null;
  requestScope?: CanvasRequestScope;
}) {
  const t = useTranslations("workflow");
  const emptyCopy = {
    my: { title: t("emptyMine"), description: t("emptyMineBody") },
    team: { title: t("emptyTeam"), description: t("emptyTeamBody") },
  } satisfies Record<WorkflowSnippetScope, { title: string; description: string }>;
  const { data, isPending, error, refetch, isFetching } =
    useWorkflowSnippetsList(scope, {
      enabled,
      page: 1,
      pageSize: 50,
      requestScope,
    });

  if (isPending && !data) {
    return (
      <div className="flex min-h-48 items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
        <span className="text-sm">{t("loading")}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-8 text-center">
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : t("loadFailed")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => refetch()}
        >
          {t("retry")}
        </Button>
      </div>
    );
  }

  const items = data?.items ?? [];
  const empty = items.length === 0;
  const copy = emptyCopy[scope];

  if (empty) {
    return (
      <Empty className="min-h-48 border border-dashed border-border/80">
        <EmptyHeader>
          <EmptyTitle>{copy.title}</EmptyTitle>
          <EmptyDescription>{copy.description}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="relative">
      {isFetching && !isPending ? (
        <div className="absolute right-0 top-0 z-10 flex items-center gap-1 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          {t("refreshing")}
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        {items.map((item) => (
          <WorkflowSnippetCard
            key={item.id}
            item={item}
            onInsertToCanvas={onInsertToCanvas}
            isInserting={insertingSnippetId === item.id}
            insertDisabled={Boolean(
              insertingSnippetId && insertingSnippetId !== item.id,
            )}
          />
        ))}
      </div>
    </div>
  );
}

export type WorkflowLibraryPanelProps = {
  open: boolean;
  onInsertToCanvas?: (snippetId: string) => void | Promise<void>;
  insertingSnippetId?: string | null;
  snippetRequestScope?: CanvasRequestScope;
  /** 团队画布：拉团队工作流，并带团队请求头 */
  isTeamFlow?: boolean;
};

/**
 * 从左上角菜单打开，在标题下方展开。个人画布只列自己的模板，团队画布只列团队模板。
 */
export function WorkflowLibraryPanel({
  open,
  onInsertToCanvas,
  insertingSnippetId,
  snippetRequestScope,
  isTeamFlow = false,
}: WorkflowLibraryPanelProps) {
  const t = useTranslations("workflow");
  const scope: WorkflowSnippetScope = isTeamFlow ? "team" : "my";

  return (
    <PopoverContent
      side="bottom"
      align="start"
      sideOffset={8}
      className={cn(
        "z-100 max-h-[80vh] relative flex flex-col gap-3 border-none bg-transparent p-0 shadow-none outline-none",
        PANEL_WIDTH_CLASSNAME,
      )}
      onOpenAutoFocus={(e) => e.preventDefault()}
    >
      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border shadow-xl"
        style={{
          background:
            "linear-gradient(138deg, #27272A 2.3%, #1D1D20 25.74%, #221C1C 43.69%, #1D1D21 59.74%, #212A2C 87.95%)",
        }}
      >
        <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-3 border-b border-border/60 bg-linear-to-b from-muted/40 to-transparent px-5 py-4">
            <div className="flex items-center gap-2 text-base font-semibold">
              <Workflow className="h-4 w-4 text-muted-foreground" />
              {t("title")}
            </div>
            <div className="hidden text-xs text-muted-foreground sm:block">
              {t("dragHint")}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 pb-4 pt-3">
            <WorkflowListScrollShell>
              <SnippetListPanel
                scope={scope}
                enabled={open}
                onInsertToCanvas={onInsertToCanvas}
                insertingSnippetId={insertingSnippetId}
                requestScope={snippetRequestScope}
              />
            </WorkflowListScrollShell>
          </div>
        </div>
      </div>
    </PopoverContent>
  );
}
