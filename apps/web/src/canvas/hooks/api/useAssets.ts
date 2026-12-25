import {
  useQuery,
  useInfiniteQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { getAssets, getAssetTags } from "@canvas/lib/api/client";
import type { Asset, AssetFileType, AssetListScope } from "@canvas/types/asset";

/**
 * 合并无限滚动各页资产，并按 id 去重。
 * 分页窗口随新增资产滑动时，相邻页可能短暂重叠；React key 必须唯一。
 */
export function flattenInfiniteAssetPages(
  pages: Array<{ data: Asset[] }> | undefined,
): Asset[] {
  if (!pages?.length) return [];
  const seen = new Set<string>();
  const result: Asset[] = [];
  for (const page of pages) {
    for (const asset of page.data ?? []) {
      if (!asset?.id || seen.has(asset.id)) continue;
      seen.add(asset.id);
      result.push(asset);
    }
  }
  return result;
}

/**
 * 获取资产列表（支持分页）
 */
export function useAssets(
  fileType?: AssetFileType,
  page = 1,
  limit = 20,
  enabled = true,
  scope: AssetListScope = "personal",
  tagId?: string,
  projectId?: string,
  contextTeamId?: string | null
) {
  return useQuery({
    queryKey: [
      "assets",
      fileType,
      page,
      limit,
      scope,
      tagId,
      projectId,
      contextTeamId ?? "no-team",
    ],
    queryFn: () =>
      getAssets({
        fileType,
        page,
        limit,
        scope,
        tagId,
        projectId,
        teamId: scope === "team" ? contextTeamId : undefined,
      }),
    enabled,
    staleTime: 0, // 不使用缓存，每次都获取最新数据
    gcTime: 0, // 不保留缓存数据
    refetchOnMount: true, // 每次挂载时重新获取
  });
}

/**
 * 获取资产列表（无限滚动）
 */
export function useInfiniteAssets(
  fileType?: AssetFileType,
  limit = 20,
  scope: AssetListScope = "personal",
  tagId?: string,
  projectId?: string,
  enabled = true,
  contextTeamId?: string | null
) {
  return useInfiniteQuery({
    queryKey: [
      "assets",
      "infinite",
      fileType,
      limit,
      scope,
      tagId,
      projectId,
      contextTeamId ?? "no-team",
    ],
    queryFn: ({ pageParam = 1 }) =>
      getAssets({
        fileType,
        page: pageParam,
        limit,
        scope,
        tagId,
        projectId,
        teamId: scope === "team" ? contextTeamId : undefined,
      }),
    enabled,
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (lastPage.hasMore) {
        return lastPage.page + 1;
      }
      return undefined;
    },
    staleTime: 0, // 不使用缓存，每次都获取最新数据
    gcTime: 0, // 不保留缓存数据
    refetchOnMount: true, // 每次挂载时重新获取
  });
}

/**
 * 获取资产标签
 */
export function useAssetTags(enabled = true) {
  return useQuery({
    queryKey: ["assets", "tags"],
    queryFn: () => getAssetTags(),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export type RefreshAssetsOptions = {
  scope?: AssetListScope;
  teamId?: string | null;
  /**
   * 传到 invalidateQueries 的 refetch options（第二参数）。
   * 仅上传等需要 await/catch 的链路应显式开启；默认 false，避免 unhandled rejection。
   */
  throwOnError?: boolean;
};

/**
 * 失效资产查询。throwOnError 必须放在 InvalidateOptions，不可塞进 query filter。
 */
export function invalidateAssetsQueries(
  queryClient: QueryClient,
  options?: RefreshAssetsOptions,
): Promise<void> {
  const refetchOptions =
    options?.throwOnError === true ? { throwOnError: true as const } : undefined;

  if (options?.scope) {
    const teamKey =
      options.scope === "team" ? (options.teamId ?? "no-team") : undefined;
    return queryClient.invalidateQueries(
      {
        predicate: (query) => {
          const key = query.queryKey;
          if (!Array.isArray(key) || key[0] !== "assets") return false;
          if (key[1] === "infinite") {
            return (
              key[4] === options.scope &&
              (options.scope !== "team" || key[7] === teamKey)
            );
          }
          return key.includes(options.scope);
        },
      },
      refetchOptions,
    );
  }
  return queryClient.invalidateQueries({ queryKey: ["assets"] }, refetchOptions);
}

/**
 * 刷新资产列表。
 * 可选按 scope / teamId 精确失效无限列表；返回 invalidation Promise 以便上传后等待。
 * 现有无参调用行为保持不变（不传播 refetch 错误）。
 */
export function useRefreshAssets() {
  const queryClient = useQueryClient();
  return (options?: RefreshAssetsOptions) =>
    invalidateAssetsQueries(queryClient, options);
}
