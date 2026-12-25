"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getAgentUserSettings,
  patchAgentUserSettings,
  type AgentUserSettings,
  type AgentUserSettingsPatch,
} from "@canvas/lib/api/agent";
import { mergeSavedAgentUserSettings } from "@canvas/lib/agent/agent-settings";
import { agentQueryKeys } from "./query-keys";

export function useAgentUserSettings(enabled = true) {
  return useQuery({
    queryKey: agentQueryKeys.userSettings(),
    queryFn: () => getAgentUserSettings(),
    enabled,
  });
}

export function usePatchAgentUserSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: AgentUserSettingsPatch) => patchAgentUserSettings(patch),
    onSuccess: (saved, patch) => {
      qc.setQueryData<AgentUserSettings>(agentQueryKeys.userSettings(), (current) =>
        mergeSavedAgentUserSettings(current, patch, saved),
      );
    },
  });
}
