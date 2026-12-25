import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { shouldAckAgentBudget } from "@canvas/lib/agent/agent-settings";
import { patchAgentProjectBudget, type AgentProjectBudget } from "@canvas/lib/api/flow";

const ackInflight = new Map<string, Promise<void>>();

export async function acknowledgeAgentBudget(
  budget: AgentProjectBudget,
  projectId: string,
  message: string,
  queryClient: QueryClient,
): Promise<void> {
  if (!shouldAckAgentBudget({ shouldRemind: budget.shouldRemind })) return;
  const key = `${projectId}:${budget.thresholdCredits}`;
  const existing = ackInflight.get(key);
  if (existing) return existing;

  const task = (async () => {
    toast.info(message);
    await patchAgentProjectBudget(projectId, {
      remindedThreshold: budget.thresholdCredits,
    });
    queryClient.setQueryData<AgentProjectBudget>(
      ["agent-project-budget", projectId],
      (current) => ({
        ...(current ?? budget),
        remindedThreshold: budget.thresholdCredits,
        shouldRemind: false,
      }),
    );
  })();
  ackInflight.set(key, task);
  try {
    await task;
  } finally {
    if (ackInflight.get(key) === task) ackInflight.delete(key);
  }
}
