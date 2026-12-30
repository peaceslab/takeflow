"use client";

import { ProjectGrid } from "@takeflow/react/stage";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  IconBack,
  IconSearch,
  IconSortAsc,
  IconSortDesc,
} from "@/components/icons";
import { Link } from "@canvas/i18n/navigation";
import {
  isFlowFolderUuid,
  useFlowFolder,
  useFlowFolders,
  useInfiniteFlowLibrary,
} from "@canvas/hooks/api/useFlow";
import { useDebounce } from "@canvas/hooks/useDebounce";
import {
  DEFAULT_FLOW_LIBRARY_SORT,
  getFlowLibrarySortSnapshot,
  subscribeFlowLibrarySort,
  writeFlowLibrarySort,
  type FlowLibrarySortBy,
} from "@canvas/lib/flow/flowLibrarySort";
import {
  CreateFlowProjectCard,
  CreateFolderToolbarButton,
  FlowFolderCard,
  FlowProjectCard,
} from "@canvas/components/flow/FlowProjectCards";
import { Input } from "@canvas/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@canvas/components/ui/select";
import { Skeleton } from "@canvas/components/ui/skeleton";
import { useUserStore } from "@canvas/stores/userStore";

const PAGE_SIZE = 20;

/** 侧边栏“画布”里的画布列表：根目录或某个文件夹下的画布和文件夹。 */
export function CanvasLibrary() {
  const t = useTranslations("app");
  const searchParams = useSearchParams();
  const folderParam = searchParams.get("folderId") ?? undefined;
  const folderId = isFlowFolderUuid(folderParam) ? folderParam : undefined;
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearch = useDebounce(searchQuery.trim(), 300);

  const userId = useUserStore((s) => s.user?.id);
  const sort = useSyncExternalStore(
    subscribeFlowLibrarySort,
    () => getFlowLibrarySortSnapshot(userId),
    () => DEFAULT_FLOW_LIBRARY_SORT,
  );
  const changeSort = (next: typeof sort) => {
    if (userId) writeFlowLibrarySort(userId, next);
  };

  const { data: folderMeta } = useFlowFolder(folderId);
  const { data: foldersInView = [] } = useFlowFolders(folderId, true);

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPending,
    error,
  } = useInfiniteFlowLibrary(
    PAGE_SIZE,
    folderId ?? "root",
    "all",
    debouncedSearch,
    "all",
    false,
    sort.sortBy,
    sort.sortDir,
    Boolean(userId),
  );

  const rows = useMemo(
    () => data?.pages.flatMap((page) => page.data) ?? [],
    [data],
  );
  const isEmpty = !isPending && rows.length === 0;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          void fetchNextPage();
        }
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const newCanvasHref = folderId
    ? `/flow/new?folderId=${encodeURIComponent(folderId)}`
    : "/flow/new";

  return (
    <div className="tf-scroll flex h-full flex-1 flex-col overflow-y-auto">
      <div className="space-y-6 px-3 py-6 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-2 text-base">
            {folderId ? (
              <>
                <Link
                  href="/flow"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={t("flow.back")}
                >
                  <IconBack className="h-5 w-5" />
                </Link>
                <span className="truncate text-foreground">
                  {folderMeta?.name ?? ""}
                </span>
              </>
            ) : (
              <h1 className="text-xl font-medium text-zinc-100">画布</h1>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full md:w-52 transition-[width] duration-200 ease-out md:focus-within:w-[280px]">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("flow.search")}
                aria-label={t("flow.searchLabel")}
                className="h-9 rounded-lg border-white/10 bg-white/5 pl-9 text-sm shadow-none transition-[box-shadow,border-color] focus-visible:border-white/25 focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:shadow-[0_0_0_1px_rgba(255,255,255,0.28),0_0_18px_rgba(255,255,255,0.16)]"
              />
            </div>
            <Select
              value={sort.sortBy}
              onValueChange={(value) =>
                changeSort({ ...sort, sortBy: value as FlowLibrarySortBy })
              }
            >
              <SelectTrigger
                className="h-9 w-36 rounded-lg border-white/10 bg-white/5 focus-visible:ring-0"
                aria-label={t("flow.sortLabel")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" className="rounded-lg">
                <SelectItem value="name">{t("flow.sortByName")}</SelectItem>
                <SelectItem value="created_at">
                  {t("flow.sortByCreated")}
                </SelectItem>
                <SelectItem value="updated_at">
                  {t("flow.sortByUpdated")}
                </SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-input/80 text-foreground hover:bg-input"
              title={
                sort.sortDir === "asc" ? t("flow.sortAsc") : t("flow.sortDesc")
              }
              onClick={() =>
                changeSort({
                  ...sort,
                  sortDir: sort.sortDir === "asc" ? "desc" : "asc",
                })
              }
            >
              {sort.sortDir === "asc" ? (
                <IconSortAsc className="h-4 w-4" />
              ) : (
                <IconSortDesc className="h-4 w-4" />
              )}
            </button>
            {folderId ? null : (
              <CreateFolderToolbarButton
                hideEmptyFoldersActive={false}
                onTurnOffHideEmptyFolders={() => {}}
              />
            )}
          </div>
        </div>

        {error && !isPending ? (
          <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive">
            {error instanceof Error ? error.message : String(error)}
          </div>
        ) : null}

        <ProjectGrid
          rows={rows}
          className="flex flex-wrap gap-3"
          create={<CreateFlowProjectCard href={newCanvasHref} />}
          loading={
            isPending && rows.length === 0
              ? Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton
                    key={index}
                    className="h-[140px] w-[250px] rounded-xl bg-white/10"
                  />
                ))
              : undefined
          }
          render={(row) =>
            row.kind === "folder" ? (
              <FlowFolderCard
                key={`folder-${row.item.id}`}
                folder={row.item}
                enableDelete
              />
            ) : (
              <FlowProjectCard
                key={`project-${row.item.id}`}
                project={row.item}
                enableDelete
                enableRename
                foldersForMove={foldersInView}
              />
            )
          }
        />
        {isEmpty ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            {debouncedSearch
              ? t("flow.noMatch")
              : "点击「新建画布」，或回到创作页打开示例"}
          </div>
        ) : null}

        {hasNextPage ? <div ref={loadMoreRef} className="h-1 w-full" /> : null}
      </div>
    </div>
  );
}
