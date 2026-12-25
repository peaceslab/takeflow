"use client";

import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  loadPromptSource,
  matchesPromptKeyword,
  refreshPromptSource,
  type PromptItem,
  type PromptSource,
  type PromptSourceCache,
} from "@canvas/lib/prompt-library/prompt-library";
import {
  useAllPromptSources,
  usePromptLibraryStore,
} from "@canvas/lib/prompt-library/prompt-library-store";

export const PROMPT_FILTER_ALL = "all";
export const PROMPT_FILTER_FAVORITES = "favorites";

export type PromptSourceStatus = {
  source: PromptSource;
  enabled: boolean;
  count: number;
  fetchedAt: number;
  loading: boolean;
  error: string;
};

const PAGE_SIZE = 48;

function queryKeyOf(source: PromptSource) {
  return ["prompt-library", source.id, source.urls.join("|")] as const;
}

/** 提示词库的数据与筛选状态；只在 enabled 为 true（面板/弹窗打开）时才拉数据 */
export function usePromptLibrary(enabled: boolean) {
  const queryClient = useQueryClient();
  const allSources = useAllPromptSources();
  const disabledSourceIds = usePromptLibraryStore((state) => state.disabledSourceIds);
  const favorites = usePromptLibraryStore((state) => state.favorites);

  const enabledSources = useMemo(() => {
    const disabled = new Set(disabledSourceIds);
    return allSources.filter((source) => !disabled.has(source.id));
  }, [allSources, disabledSourceIds]);

  const queries = useQueries({
    queries: enabledSources.map((source) => ({
      queryKey: queryKeyOf(source),
      queryFn: () =>
        loadPromptSource(source, (fresh) => queryClient.setQueryData(queryKeyOf(source), fresh)),
      enabled,
      staleTime: Infinity,
      gcTime: 30 * 60 * 1000,
      retry: 1,
    })),
  });

  const [filter, setFilter] = useState<string>(PROMPT_FILTER_ALL);
  const [keyword, setKeyword] = useState("");
  const deferredKeyword = useDeferredValue(keyword.trim());
  const [limit, setLimit] = useState(PAGE_SIZE);

  const statuses = useMemo<PromptSourceStatus[]>(() => {
    const byId = new Map(enabledSources.map((source, index) => [source.id, queries[index]]));
    return allSources.map((source) => {
      const query = byId.get(source.id);
      const data = query?.data as PromptSourceCache | undefined;
      return {
        source,
        enabled: Boolean(query),
        count: data?.items.length ?? 0,
        fetchedAt: data?.fetchedAt ?? 0,
        loading: Boolean(query?.isFetching),
        error: query?.error instanceof Error ? query.error.message : "",
      };
    });
  }, [allSources, enabledSources, queries]);

  const pool = useMemo<PromptItem[]>(() => {
    if (filter === PROMPT_FILTER_FAVORITES) return favorites;
    const out: PromptItem[] = [];
    enabledSources.forEach((source, index) => {
      if (filter !== PROMPT_FILTER_ALL && filter !== source.id) return;
      const data = queries[index]?.data as PromptSourceCache | undefined;
      if (data) out.push(...data.items);
    });
    return out;
  }, [enabledSources, favorites, filter, queries]);

  const filtered = useMemo(
    () => (deferredKeyword ? pool.filter((item) => matchesPromptKeyword(item, deferredKeyword)) : pool),
    [pool, deferredKeyword],
  );

  const changeFilter = useCallback((next: string) => {
    setFilter(next);
    setLimit(PAGE_SIZE);
  }, []);
  const changeKeyword = useCallback((next: string) => {
    setKeyword(next);
    setLimit(PAGE_SIZE);
  }, []);
  const loadMore = useCallback(() => setLimit((current) => current + PAGE_SIZE), []);

  const refresh = useCallback(
    async (sourceId?: string) => {
      const targets = sourceId
        ? enabledSources.filter((source) => source.id === sourceId)
        : enabledSources;
      const results = await Promise.allSettled(
        targets.map(async (source) => {
          const fresh = await refreshPromptSource(source);
          queryClient.setQueryData(queryKeyOf(source), fresh);
        }),
      );
      return {
        success: results.filter((result) => result.status === "fulfilled").length,
        failed: results.filter((result) => result.status === "rejected").length,
      };
    },
    [enabledSources, queryClient],
  );

  const initialLoading =
    filter !== PROMPT_FILTER_FAVORITES && pool.length === 0 && queries.some((query) => query.isLoading);
  const allFailed =
    enabledSources.length > 0 && queries.length > 0 && queries.every((query) => query.isError);

  return {
    sources: enabledSources,
    statuses,
    filter,
    setFilter: changeFilter,
    keyword,
    setKeyword: changeKeyword,
    items: filtered.slice(0, limit),
    total: filtered.length,
    hasMore: filtered.length > limit,
    loadMore,
    refresh,
    initialLoading,
    allFailed,
  };
}

export function useIsPromptFavorite(id: string) {
  return usePromptLibraryStore((state) => state.favorites.some((item) => item.id === id));
}
