import type { GenerationPreferenceMediaType } from "@canvas/lib/api/agent/client";

export const agentQueryKeys = {
  all: ["agent"] as const,
  bootstrap: () => [...agentQueryKeys.all, "bootstrap"] as const,
  userSettings: () => [...agentQueryKeys.all, "user-settings"] as const,
  conversations: () => [...agentQueryKeys.all, "conversations"] as const,
  conversation: (id: string) => [...agentQueryKeys.all, "conversation", id] as const,
  messages: (conversationId: string) =>
    [...agentQueryKeys.all, "messages", conversationId] as const,
  skills: () => [...agentQueryKeys.all, "skills"] as const,
  run: (runId: string) => [...agentQueryKeys.all, "run", runId] as const,
  generationPreferences: (
    conversationId: string,
    mediaType: GenerationPreferenceMediaType,
    modelId: string,
  ) =>
    [...agentQueryKeys.all, "generation-preferences", conversationId, mediaType, modelId] as const,
};
