import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  deleteGenerationHistoryItem,
  getGenerationHistory,
} from "@canvas/lib/api/generation-history";
import type { AssetFileType } from "@canvas/types/asset";

const HISTORY_KEY = "generation-history";

export function useGenerationHistory(filter: {
  fileType?: AssetFileType;
  projectId?: string;
  enabled?: boolean;
  limit?: number;
}) {
  const limit = filter.limit ?? 24;
  return useInfiniteQuery({
    queryKey: [HISTORY_KEY, filter.fileType ?? "all", filter.projectId ?? "all", limit],
    queryFn: ({ pageParam }) =>
      getGenerationHistory({
        fileType: filter.fileType,
        projectId: filter.projectId,
        page: pageParam,
        limit,
      }),
    enabled: filter.enabled ?? true,
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    staleTime: 0,
    refetchOnMount: "always",
  });
}

export function useDeleteGenerationHistoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteGenerationHistoryItem,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [HISTORY_KEY] }),
  });
}
