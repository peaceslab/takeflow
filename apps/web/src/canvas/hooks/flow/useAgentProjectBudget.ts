"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mergeSavedAgentBudget } from "@canvas/lib/agent/agent-settings";
import {
  getAgentProjectBudget,
  patchAgentProjectBudget,
  type AgentProjectBudget,
} from "@canvas/lib/api/flow";

type AgentProjectBudgetPatch = Partial<
  Pick<AgentProjectBudget, "enabled" | "thresholdCredits" | "remindedThreshold">
>;

export function useAgentProjectBudget(projectId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["agent-project-budget", projectId],
    queryFn: () => getAgentProjectBudget(projectId!),
    enabled: Boolean(projectId) && enabled,
  });
}

export function usePatchAgentProjectBudget(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: AgentProjectBudgetPatch) => patchAgentProjectBudget(projectId!, patch),
    onSuccess: (saved, patch) => {
      qc.setQueryData<AgentProjectBudget>(["agent-project-budget", projectId], (current) =>
        mergeSavedAgentBudget(current, patch, saved),
      );
    },
  });
}
