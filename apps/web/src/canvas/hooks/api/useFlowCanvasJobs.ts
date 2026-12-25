import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  copyFlowProject,
  listFlowCanvasJobs,
  migrateFlowProject,
} from "@canvas/lib/api/flowCanvasJobs";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";
import { getAccessToken } from "@canvas/lib/api/token";

export const flowCanvasJobsQueryKey = (page: number, pageSize: number) =>
  ["flow-canvas-jobs", page, pageSize] as const;

export function useFlowCanvasJobs(page = 1, pageSize = 20) {
  const hasToken = typeof window !== "undefined" && Boolean(getAccessToken());

  return useQuery({
    queryKey: flowCanvasJobsQueryKey(page, pageSize),
    queryFn: () => listFlowCanvasJobs({ page, pageSize }),
    enabled: hasToken,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });
}

export function useCopyFlowProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      name,
      requestScope,
    }: {
      projectId: string;
      name?: string;
      requestScope?: FlowProjectRequestScope;
    }) =>
      copyFlowProject(
        projectId,
        name?.trim() ? { name: name.trim() } : undefined,
        requestScope,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flow-canvas-jobs"] });
    },
  });
}

export function useMigrateFlowProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      targetTeamId,
      requestScope,
    }: {
      projectId: string;
      targetTeamId: string;
      requestScope?: FlowProjectRequestScope;
    }) =>
      migrateFlowProject(projectId, { targetTeamId }, requestScope),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["flow-canvas-jobs"] });
      queryClient.invalidateQueries({
        queryKey: ["flow-project", variables.projectId],
      });
    },
  });
}
