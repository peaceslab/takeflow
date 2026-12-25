"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listAgentSkills } from "@canvas/lib/api/agent";
import { agentQueryKeys } from "./query-keys";

/**
 * Skill list/detail queries only — no Conversation Skill binding.
 * Per-run skill lives in Composer draft → Create Run V2 skillSelection.
 */

/** Official active skills — dedicated query to avoid pagination mixing with personal list. */
export function useAgentOfficialSkills(enabled = true) {
  return useQuery({
    queryKey: [...agentQueryKeys.skills(), "official", "active"] as const,
    queryFn: () => listAgentSkills({ sourceType: "official", status: "active", limit: 100 }),
    enabled,
    staleTime: 60_000,
  });
}

/** Current user's active personal skills. */
export function useAgentUserSkills(enabled = true) {
  return useQuery({
    queryKey: [...agentQueryKeys.skills(), "user", "active"] as const,
    queryFn: () => listAgentSkills({ sourceType: "user", status: "active", limit: 100 }),
    enabled,
    staleTime: 30_000,
  });
}

/** @deprecated Use useAgentOfficialSkills + useAgentUserSkills. */
export function useAgentSkills(enabled = true) {
  return useAgentOfficialSkills(enabled);
}

/** @deprecated Use useAgentOfficialSkills + useAgentUserSkills. */
export function useAgentSkillsManage(enabled = true) {
  return useAgentUserSkills(enabled);
}

export function useInvalidateAgentSkills() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: agentQueryKeys.skills() });
}
