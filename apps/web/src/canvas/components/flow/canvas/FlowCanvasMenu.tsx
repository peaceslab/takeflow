"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Folder,
  History,
  House,
  LayoutGrid,
  Settings,
  Plus,
  Search,
  Workflow,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@canvas/components/ui/popover";
import { Input } from "@canvas/components/ui/input";
import { Skeleton } from "@canvas/components/ui/skeleton";
import { useFlowFolder, useInfiniteFlowLibrary } from "@canvas/hooks/api/useFlow";
import { useDebounce } from "@canvas/hooks/useDebounce";
import { useRouter } from "@canvas/i18n/navigation";
import { cn } from "@canvas/lib/utils";

const LIST_LIMIT = 50;

const ITEM_CLASS =
  "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-foreground/90 transition-colors hover:bg-accent";

/** 画布左上角菜单：回首页、生成历史、工作流，以及在文件夹里切换画布。 */
export function FlowCanvasMenu({
  projectId,
  onBack,
  onOpenHistory,
  onOpenWorkflow,
}: {
  projectId?: string;
  onBack: () => void;
  onOpenHistory: () => void;
  onOpenWorkflow: () => void;
}) {
  const t = useTranslations("flow.topMenu");
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("open")}
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md pr-1 outline-none transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <span aria-label="TakeFlow" role="img" className="tf-mark size-8" />
          <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-180")} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className="w-72 p-1.5"
        // 焦点回到菜单按钮会被刚打开的生成历史面板当成外部焦点而关掉它
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <button type="button" className={ITEM_CLASS} onClick={() => run(onBack)}>
          <House className="size-4 text-muted-foreground" />
          {t("home")}
        </button>
        <button type="button" className={ITEM_CLASS} onClick={() => run(onOpenHistory)}>
          <History className="size-4 text-muted-foreground" />
          {t("history")}
        </button>
        <button type="button" className={ITEM_CLASS} onClick={() => run(onOpenWorkflow)}>
          <Workflow className="size-4 text-muted-foreground" />
          {t("workflow")}
        </button>
        <button
          type="button"
          className={ITEM_CLASS}
          onClick={() =>
            run(() => {
              router.push("/?view=settings");
            })
          }
        >
          <Settings className="size-4 text-muted-foreground" />
          {t("settings")}
        </button>
        <div className="my-1.5 h-px bg-border/60" />
        {open ? <CanvasSwitcher projectId={projectId} onNavigate={() => setOpen(false)} /> : null}
      </PopoverContent>
    </Popover>
  );
}

function CanvasSwitcher({ projectId, onNavigate }: { projectId?: string; onNavigate: () => void }) {
  const t = useTranslations("flow.topMenu");
  const router = useRouter();
  const [folderId, setFolderId] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");
  const query = useDebounce(search.trim(), 250);
  const searching = query.length > 0;

  const { data: folder } = useFlowFolder(folderId, !searching);
  const { data, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteFlowLibrary(
    LIST_LIMIT,
    searching ? "all" : (folderId ?? "root"),
    searching ? "project" : "all",
    query,
    "all",
    false,
    "updated_at",
    "desc",
  );
  const rows = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);

  const go = (href: string) => {
    onNavigate();
    router.push(href);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between px-2.5 pt-0.5 text-xs text-muted-foreground">
        <span>{t("switch")}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-accent hover:text-foreground"
          onClick={() => go(folderId ? `/flow/new?folderId=${encodeURIComponent(folderId)}` : "/flow/new")}
        >
          <Plus className="size-3.5" />
          {t("newCanvas")}
        </button>
      </div>
      <div className="relative px-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("search")}
          className="h-8 border-white/10 bg-white/5 pl-8 text-sm focus-visible:ring-0"
        />
      </div>
      {!searching && folderId ? (
        <button
          type="button"
          className="flex items-center gap-1 px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => setFolderId(folder?.parent_id ?? undefined)}
        >
          <ChevronLeft className="size-3.5" />
          <span className="truncate">{folder?.name ?? t("back")}</span>
        </button>
      ) : null}
      <div className="max-h-72 overflow-y-auto">
        {isPending ? (
          <div className="space-y-1 px-1">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-8 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="px-2.5 py-4 text-center text-xs text-muted-foreground">
            {searching ? t("noMatch") : t("empty")}
          </p>
        ) : (
          rows.map((row) =>
            row.kind === "folder" ? (
              <button
                key={`folder-${row.item.id}`}
                type="button"
                className={ITEM_CLASS}
                onClick={() => setFolderId(row.item.id)}
              >
                <Folder className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{row.item.name}</span>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ) : (
              <button
                key={`project-${row.item.id}`}
                type="button"
                className={cn(ITEM_CLASS, row.item.id === projectId && "bg-accent/60")}
                onClick={() => (row.item.id === projectId ? onNavigate() : go(`/flow/${row.item.id}`))}
              >
                <LayoutGrid className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{row.item.name || t("untitled")}</span>
                {row.item.id === projectId ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
              </button>
            ),
          )
        )}
        {hasNextPage ? (
          <button
            type="button"
            className="w-full px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {t("loadMore")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
