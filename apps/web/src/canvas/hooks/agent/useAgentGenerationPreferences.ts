"use client";

import { useEffect, useMemo, useRef } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AgentApiError } from "@canvas/lib/api/agent";
import {
  deleteAgentGenerationPreferences,
  getAgentGenerationPreferences,
  putAgentGenerationPreferences,
  type GenerationPreferenceMediaType,
} from "@canvas/lib/api/agent/client";
import type { GenerationPreference, PutGenerationPreferenceBody } from "@canvas/lib/api/agent/types";
import { agentQueryKeys } from "./query-keys";

type MediaType = GenerationPreferenceMediaType;

export type AgentGenerationPreferenceStatus =
  | { kind: "none" }
  | { kind: "active"; preference: GenerationPreference }
  | { kind: "expired" }
  | { kind: "model_unavailable" };

export function useAgentGenerationPreferences(params: {
  conversationId: string | null;
  mediaType?: MediaType;
  modelId: string | null;
  capabilityVersion: string | null;
}) {
  const qc = useQueryClient();
  const tAgent = useTranslations("agentUi");
  const mediaType = params.mediaType ?? "image";
  const enabled = Boolean(params.conversationId && params.modelId);

  const latestScopeRef = useRef<{ conversationId: string | null; modelId: string | null }>({
    conversationId: params.conversationId,
    modelId: params.modelId,
  });
  useEffect(() => {
    latestScopeRef.current = { conversationId: params.conversationId, modelId: params.modelId };
  }, [params.conversationId, params.modelId]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const queryKey = useMemo(() => {
    if (!params.conversationId || !params.modelId) return null;
    return agentQueryKeys.generationPreferences(params.conversationId, mediaType, params.modelId);
  }, [params.conversationId, params.modelId, mediaType]);

  const query = useQuery({
    queryKey: queryKey ?? ["__disabled__"],
    enabled: Boolean(enabled && queryKey),
    retry: 1,
    queryFn: async () => {
      if (!params.conversationId || !params.modelId) return { kind: "none" } as const;
      try {
        const pref = await getAgentGenerationPreferences(params.conversationId, {
          mediaType,
          modelId: params.modelId,
        });
        if (!pref) return { kind: "none" } as const;
        return { kind: "active", preference: pref } as const;
      } catch (err) {
        if (err instanceof AgentApiError) {
          // Legacy empty-state used 404; keep mapping during rollout.
          if (err.code === "RESOURCE_NOT_FOUND") return { kind: "none" } as const;
          if (err.code === "MODEL_PARAMETER_UNSUPPORTED") return { kind: "expired" } as const;
          if (err.code === "MODEL_UNAVAILABLE") return { kind: "model_unavailable" } as const;
        }
        throw err;
      }
    },
  });

  // Stable identity: consumers put this in effect deps, and a fresh literal on every
  // render (query.data undefined while loading or after an unmapped error) would loop.
  const preferenceStatus = useMemo<AgentGenerationPreferenceStatus>(
    () => query.data ?? { kind: "none" },
    [query.data],
  );

  const saveMutation = useMutation({
    mutationFn: async (next: {
      conversationId: string;
      modelId: string;
      capabilityVersion: string;
      parameters: Record<string, string | number | boolean>;
    }) => {
      const body: PutGenerationPreferenceBody = {
        capabilityVersion: next.capabilityVersion,
        parameters: next.parameters,
      };
      return putAgentGenerationPreferences(next.conversationId, mediaType, next.modelId, body);
    },
    onSuccess: async (_data, variables) => {
      if (!mountedRef.current) return;
      void qc.invalidateQueries({
        queryKey: agentQueryKeys.generationPreferences(
          variables.conversationId,
          mediaType,
          variables.modelId,
        ),
      });
    },
    onError: (err, variables) => {
      if (!mountedRef.current) return;
      const current = latestScopeRef.current;
      if (current.conversationId !== variables.conversationId) return;
      if (current.modelId !== variables.modelId) return;
      if (err instanceof AgentApiError) toast.error(err.message);
      else toast.error(tAgent("errors.saveFailed"));
    },
  });

  const clearMutation = useMutation({
    mutationFn: async (variables: { conversationId: string; modelId: string }) => {
      return deleteAgentGenerationPreferences(variables.conversationId, mediaType, variables.modelId);
    },
    onSuccess: async (_data, variables) => {
      if (!mountedRef.current) return;
      void qc.invalidateQueries({
        queryKey: agentQueryKeys.generationPreferences(
          variables.conversationId,
          mediaType,
          variables.modelId,
        ),
      });
    },
    onError: (err, variables) => {
      if (!mountedRef.current) return;
      const current = latestScopeRef.current;
      if (current.conversationId !== variables.conversationId) return;
      if (current.modelId !== variables.modelId) return;
      if (err instanceof AgentApiError) toast.error(err.message);
      else toast.error(tAgent("errors.clearFailed"));
    },
  });

  const save = async (parameters: Record<string, string | number | boolean>) => {
    if (!params.conversationId || !params.modelId || !params.capabilityVersion) {
      throw new Error("Missing scope/capabilityVersion");
    }
    const scope = { conversationId: params.conversationId, modelId: params.modelId };
    await saveMutation.mutateAsync({
      conversationId: params.conversationId,
      modelId: params.modelId,
      capabilityVersion: params.capabilityVersion,
      parameters,
    });
    return scope;
  };

  const clear = async () => {
    if (!params.conversationId || !params.modelId) {
      throw new Error("Missing scope");
    }
    const scope = { conversationId: params.conversationId, modelId: params.modelId };
    await clearMutation.mutateAsync({
      conversationId: params.conversationId,
      modelId: params.modelId,
    });
    return scope;
  };

  return {
    status: preferenceStatus,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSaving: saveMutation.isPending,
    isClearing: clearMutation.isPending,
    preference:
      preferenceStatus.kind === "active" ? preferenceStatus.preference : null,
    save,
    clear,
    refetch: query.refetch,
  };
}

