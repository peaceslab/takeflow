"use client";

import { useQuery } from "@tanstack/react-query";
import { listAgentMessages } from "@canvas/lib/api/agent";
import { agentQueryKeys } from "./query-keys";

export function useAgentMessages(conversationId: string | null, enabled = true) {
  return useQuery({
    queryKey: agentQueryKeys.messages(conversationId ?? ""),
    queryFn: () => listAgentMessages(conversationId!, { limit: 100 }),
    enabled: Boolean(conversationId) && enabled,
    staleTime: 10_000,
  });
}
