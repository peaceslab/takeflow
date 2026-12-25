"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchAgentBootstrap } from "@canvas/lib/api/agent";
import { agentQueryKeys } from "./query-keys";

export function useAgentBootstrap(enabled = true) {
  return useQuery({
    queryKey: agentQueryKeys.bootstrap(),
    queryFn: fetchAgentBootstrap,
    enabled,
    // Provider catalog / Agent adapter availability can change after restarts;
    // always revalidate when the Agent panel opens.
    staleTime: 0,
    refetchOnMount: "always",
  });
}
