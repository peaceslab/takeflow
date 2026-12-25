"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import {
  createAgentConversation,
  deleteAgentConversation,
  getAgentConversation,
  listAgentConversations,
  updateAgentConversation,
  type AgentConversation,
  type AgentConversationListResponse,
  type CreateConversationInput,
  type UpdateConversationInput,
} from "@canvas/lib/api/agent";
import { agentQueryKeys } from "./query-keys";

/** Conversation PATCH domains. Skill is Composer-draft / Create Run V2 only — not a PATCH domain. */
export type ConversationUpdateDomain = "general";

export type UpdateConversationVars = {
  id: string;
  input: UpdateConversationInput;
  domain?: ConversationUpdateDomain;
};

export function resolveConversationUpdateDomain(
  _input: UpdateConversationInput,
): ConversationUpdateDomain {
  return "general";
}

/**
 * Apply only fields present in this PATCH from the server row onto the cached row.
 * Prevents a late response from overwriting newer fields from a concurrent PATCH.
 */
export function mergeConversationPatchIntoCache(
  prev: AgentConversation | undefined,
  server: AgentConversation,
  patch: UpdateConversationInput,
): AgentConversation {
  if (!prev) return server;
  const next: AgentConversation = { ...prev };
  const keys = Object.keys(patch) as (keyof UpdateConversationInput)[];
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    (next as Record<string, unknown>)[key as string] = (
      server as Record<string, unknown>
    )[key as string];
  }
  next.id = server.id;
  if ("updatedAt" in server && server.updatedAt != null) {
    next.updatedAt = server.updatedAt;
  }
  if ("title" in patch && server.title != null) {
    next.title = server.title;
  }
  return next;
}

function domainGenKey(conversationId: string, domain: ConversationUpdateDomain): string {
  return `${conversationId}:${domain}`;
}

/** Awaitable: GET conversation and write detail + list cache (full authoritative row). */
export async function fetchAndApplyAuthoritativeConversation(
  qc: QueryClient,
  conversationId: string,
): Promise<AgentConversation> {
  const data = await getAgentConversation(conversationId);
  qc.setQueryData(agentQueryKeys.conversation(conversationId), data);
  qc.setQueryData(
    agentQueryKeys.conversations(),
    (prev: AgentConversationListResponse | undefined) => {
      if (!prev) {
        return { data: [data], nextCursor: null };
      }
      const exists = prev.data.some((c) => c.id === data.id);
      return {
        ...prev,
        data: exists
          ? prev.data.map((c) => (c.id === data.id ? data : c))
          : [data, ...prev.data],
      };
    },
  );
  return data;
}

export function useAgentConversations(enabled = true) {
  return useQuery({
    queryKey: agentQueryKeys.conversations(),
    queryFn: () => listAgentConversations({ limit: 50 }),
    enabled,
    staleTime: 30_000,
  });
}

export function useAgentConversation(conversationId: string | null, enabled = true) {
  return useQuery({
    queryKey: agentQueryKeys.conversation(conversationId ?? ""),
    queryFn: () => getAgentConversation(conversationId!),
    enabled: Boolean(conversationId) && enabled,
  });
}

export function useCreateAgentConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConversationInput) => createAgentConversation(input),
    onSuccess: (created) => {
      qc.setQueryData(
        agentQueryKeys.conversations(),
        (prev: AgentConversationListResponse | undefined) => {
          if (!prev) {
            return { data: [created], nextCursor: null };
          }
          return {
            ...prev,
            data: [created, ...prev.data.filter((c) => c.id !== created.id)],
          };
        },
      );
      void qc.invalidateQueries({ queryKey: agentQueryKeys.conversations() });
    },
  });
}

/**
 * Conversation PATCH with per-(conversationId, domain) generation.
 * Skill is not patched here — Composer draft + Create Run V2 skillSelection only.
 */
export function useUpdateAgentConversation() {
  const qc = useQueryClient();
  const latestGenByKey = useRef(new Map<string, number>());
  return useMutation({
    mutationFn: (vars: UpdateConversationVars) =>
      updateAgentConversation(vars.id, vars.input),
    onMutate: (vars) => {
      const domain = vars.domain ?? resolveConversationUpdateDomain(vars.input);
      const key = domainGenKey(vars.id, domain);
      const gen = (latestGenByKey.current.get(key) ?? 0) + 1;
      latestGenByKey.current.set(key, gen);
      return { gen, domain, key };
    },
    onSuccess: (data, vars, ctx) => {
      if (!ctx || ctx.gen !== latestGenByKey.current.get(ctx.key)) {
        return;
      }
      const detailKey = agentQueryKeys.conversation(data.id);
      const merged = mergeConversationPatchIntoCache(
        qc.getQueryData<AgentConversation>(detailKey),
        data,
        vars.input,
      );
      qc.setQueryData(detailKey, merged);
      qc.setQueryData(
        agentQueryKeys.conversations(),
        (prev: AgentConversationListResponse | undefined) => {
          if (!prev) return prev;
          return {
            ...prev,
            data: prev.data.map((c) =>
              c.id === data.id
                ? mergeConversationPatchIntoCache(c, data, vars.input)
                : c,
            ),
          };
        },
      );
      void qc.invalidateQueries({ queryKey: agentQueryKeys.conversations() });
    },
    onError: (_err, vars, ctx) => {
      if (!ctx || ctx.gen !== latestGenByKey.current.get(ctx.key)) {
        return;
      }
      void qc.invalidateQueries({ queryKey: agentQueryKeys.conversation(vars.id) });
      void qc.invalidateQueries({ queryKey: agentQueryKeys.conversations() });
    },
  });
}

export function useDeleteAgentConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAgentConversation(id),
    onSuccess: (_void, id) => {
      qc.setQueryData(
        agentQueryKeys.conversations(),
        (prev: AgentConversationListResponse | undefined) => {
          if (!prev) return prev;
          return { ...prev, data: prev.data.filter((c) => c.id !== id) };
        },
      );
      void qc.invalidateQueries({ queryKey: agentQueryKeys.conversations() });
      qc.removeQueries({ queryKey: agentQueryKeys.conversation(id) });
      qc.removeQueries({ queryKey: agentQueryKeys.messages(id) });
    },
  });
}
