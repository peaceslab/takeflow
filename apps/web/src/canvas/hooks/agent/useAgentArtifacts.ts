"use client";

import { useTransition, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getAgentArtifact,
  listConversationArtifacts,
  submitArtifactGenerationResult,
  type AgentArtifact,
} from "@canvas/lib/api/agent";
import { getTask } from "@canvas/lib/api/tasks";
import {
  flushActionResultQueue,
  flushArtifactResultQueue,
  isArtifactResultQueued,
  isArtifactResultSyncBlocked,
  listArtifactResultSyncErrors,
  coordinateArtifactResultSubmit,
  resolveAgentClientUserId,
  type ArtifactResultSyncError,
} from "@canvas/lib/agent/action-executor";
import { submitAgentActionResult } from "@canvas/lib/api/agent";
import { sanitizeMarkdownHref } from "@canvas/lib/agent/safe-markdown";
import { buildSafeArtifactDisplayMetadata } from "@canvas/lib/agent/artifact-media";
import {
  buildArtifactResultFlightKey,
  buildArtifactResultIdempotencyKey,
} from "@canvas/lib/agent/artifact-result-key";
import { buildFailedArtifactResultBody } from "@canvas/lib/agent/artifact-task-error";

/**
 * Load conversation artifacts; poll pending generation tasks and report results.
 * Does not resume Runs or re-execute Actions.
 */
export function useAgentArtifacts(conversationId: string | null, enabled: boolean) {
  const [artifacts, setArtifacts] = useState<AgentArtifact[]>([]);
  const [initialLoading, startRefresh] = useTransition();
  const [refreshing, setRefreshing] = useState(false);
  const [syncErrors, setSyncErrors] = useState<ArtifactResultSyncError[]>([]);
  const reportedRef = useRef<Set<string>>(new Set());
  const conversationIdRef = useRef(conversationId);
  useLayoutEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId]);

  const refreshSyncErrors = useCallback(() => {
    const userId = resolveAgentClientUserId();
    const conv = conversationIdRef.current;
    if (!userId || !conv) {
      setSyncErrors([]);
      return;
    }
    setSyncErrors(
      listArtifactResultSyncErrors({ userId, conversationId: conv }),
    );
  }, []);

  const loadArtifacts = useCallback(async () => {
    if (!conversationId) return;
    try {
      const res = await listConversationArtifacts(conversationId);
      if (conversationIdRef.current !== conversationId) return;
      setArtifacts(res.data ?? []);
      refreshSyncErrors();
    } catch {
      /* ignore transient */
    }
  }, [conversationId, refreshSyncErrors]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadArtifacts();
    } finally {
      setRefreshing(false);
    }
  }, [loadArtifacts]);

  useEffect(() => {
    reportedRef.current.clear();
    refreshSyncErrors();
  }, [conversationId, refreshSyncErrors]);

  useEffect(() => {
    if (!enabled || !conversationId) return;
    startRefresh(loadArtifacts);
  }, [enabled, conversationId, loadArtifacts]);

  const markReported = useCallback(
    (flightKey: string, reportKey: string, expectedConversationId: string) => {
      if (conversationIdRef.current !== expectedConversationId) return;
      reportedRef.current.add(reportKey);
      reportedRef.current.add(flightKey);
    },
    [],
  );

  const postResult = useCallback(
    (artifactId: string, body: Record<string, unknown>) =>
      submitArtifactGenerationResult(artifactId, body as never),
    [],
  );

  /** Throws on failure — coordinate/409 path classifies retryable vs fatal. */
  const fetchArtifactAuthority = useCallback(async (artifactId: string) => {
    const artifact = await getAgentArtifact(artifactId);
    return {
      status: artifact.status,
      generationTaskId: artifact.generationTaskId,
      assetId: artifact.assetId,
    };
  }, []);

  const flushQueues = useCallback(async () => {
    const userId = resolveAgentClientUserId() ?? undefined;
    void flushActionResultQueue(
      (runId, actionId, body) =>
        submitAgentActionResult(runId, actionId, body as never),
      userId ? { userId } : undefined,
    );
    const conversationIdNow = conversationIdRef.current;
    if (!userId || !conversationIdNow) return;

    await flushArtifactResultQueue(
      postResult,
      { userId, conversationId: conversationIdNow },
      {
        fetchArtifact: fetchArtifactAuthority,
        onSuccess: async (item) => {
          // Persistence already applied for item.conversationId; UI only.
          if (conversationIdRef.current !== conversationIdNow) return;
          const reportKey = `${item.artifactId}:${item.generationTaskId}`;
          markReported(item.id, reportKey, conversationIdNow);
          await refresh();
        },
        onFatal: async () => {
          if (conversationIdRef.current !== conversationIdNow) return;
          refreshSyncErrors();
        },
      },
    );
    if (conversationIdRef.current === conversationIdNow) {
      refreshSyncErrors();
    }
  }, [
    fetchArtifactAuthority,
    markReported,
    postResult,
    refresh,
    refreshSyncErrors,
  ]);

  useEffect(() => {
    if (!enabled) return;
    void flushQueues();
    const onOnline = () => {
      void flushQueues();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [enabled, flushQueues]);

  const retryArtifactSync = useCallback(
    async (artifactId: string) => {
      const userId = resolveAgentClientUserId();
      const conv = conversationIdRef.current;
      if (!userId || !conv) return;

      const fatal = listArtifactResultSyncErrors({
        userId,
        conversationId: conv,
      }).find((e) => e.artifactId === artifactId);
      if (!fatal) return;

      // UI memory only — persistence goes through coordinate (A's slots).
      reportedRef.current.delete(fatal.flightKey);
      reportedRef.current.delete(
        `${fatal.artifactId}:${fatal.generationTaskId}`,
      );

      // Registers item flight lock synchronously before any POST.
      const outcome = await coordinateArtifactResultSubmit({
        userId,
        conversationId: conv,
        artifactId: fatal.artifactId,
        generationTaskId: fatal.generationTaskId,
        body: fatal.body,
        post: postResult,
        fetchArtifact: fetchArtifactAuthority,
        clearFatalBeforeSubmit: true,
      });

      // Outcome already written to A's queue/fatal/success slots.
      if (conversationIdRef.current !== conv) return;

      if (outcome.kind === "success") {
        markReported(
          fatal.flightKey,
          `${fatal.artifactId}:${fatal.generationTaskId}`,
          conv,
        );
        await refresh();
        return;
      }

      refreshSyncErrors();
    },
    [
      fetchArtifactAuthority,
      markReported,
      postResult,
      refresh,
      refreshSyncErrors,
    ],
  );

  useEffect(() => {
    if (!enabled || !conversationId) return;
    let cancelled = false;
    const expectedConversationId = conversationId;

    const tick = async () => {
      await flushQueues();
      if (cancelled) return;

      const userId = resolveAgentClientUserId();
      // Snapshot pending for this conversation at tick start.
      const pending = artifacts.filter(
        (a) => a.status === "pending" && a.generationTaskId,
      );

      for (const art of pending) {
        if (cancelled) return;

        const artifactId = String(art.artifactId ?? art.id ?? "");
        const taskId = String(art.generationTaskId);
        if (!artifactId || !taskId) continue;
        if (!userId) continue;

        const reportKey = `${artifactId}:${taskId}`;
        const flightKey = buildArtifactResultFlightKey({
          userId,
          conversationId: expectedConversationId,
          artifactId,
          generationTaskId: taskId,
        });

        // Only skip UI-side duplicates when still on this conversation.
        if (
          conversationIdRef.current === expectedConversationId &&
          (reportedRef.current.has(reportKey) ||
            reportedRef.current.has(flightKey))
        ) {
          continue;
        }

        if (
          isArtifactResultSyncBlocked({
            userId,
            conversationId: expectedConversationId,
            artifactId,
            generationTaskId: taskId,
          })
        ) {
          markReported(flightKey, reportKey, expectedConversationId);
          continue;
        }

        // Queued backoff — flush owns; still join if already in-flight via coordinate below.
        if (
          isArtifactResultQueued({
            userId,
            conversationId: expectedConversationId,
            artifactId,
            generationTaskId: taskId,
          })
        ) {
          continue;
        }

        try {
          const task = await getTask(taskId);
          if (cancelled) return;

          const status = String(task.status ?? "");
          const rawUpdated =
            (task as { updatedAt?: string }).updatedAt ??
            task.createdAt ??
            new Date().toISOString();
          const parsedUpdated = new Date(rawUpdated);
          const sourceUpdatedAt = Number.isFinite(parsedUpdated.getTime())
            ? parsedUpdated.toISOString()
            : new Date().toISOString();

          if (status === "completed" || status === "succeeded") {
            const item = Array.isArray(task.items) ? task.items[0] : undefined;
            const assetId = item?.id ? String(item.id) : null;
            if (!assetId) continue;

            const rawUrl = item?.url ? String(item.url) : null;
            const url = rawUrl ? sanitizeMarkdownHref(rawUrl) : null;
            const artifactMediaType =
              art.artifactType === "video" || art.artifactType === "image"
                ? art.artifactType
                : "image";
            const durationRaw =
              (item as { duration?: number })?.duration ??
              (item as { durationSeconds?: number })?.durationSeconds;
            const duration =
              typeof durationRaw === "number" && Number.isFinite(durationRaw)
                ? durationRaw
                : undefined;
            const posterRaw =
              (item as { poster?: string; coverUrl?: string; thumbnailUrl?: string })
                ?.poster ??
              (item as { coverUrl?: string })?.coverUrl ??
              (item as { thumbnailUrl?: string })?.thumbnailUrl;
            const poster =
              typeof posterRaw === "string" && posterRaw.trim()
                ? sanitizeMarkdownHref(posterRaw.trim())
                : undefined;

            const displayMetadata = buildSafeArtifactDisplayMetadata({
              assetId,
              mediaType: artifactMediaType,
              url,
              poster,
              width: (item as { width?: number })?.width,
              height: (item as { height?: number })?.height,
              duration,
            });

            const body = {
              schemaVersion: "1.0" as const,
              resultIdempotencyKey: buildArtifactResultIdempotencyKey({
                artifactId,
                generationTaskId: taskId,
                status: "ready",
                assetId,
              }),
              status: "ready" as const,
              generationTaskId: taskId,
              assetId,
              sourceUpdatedAt,
              displayMetadata,
            };

            // Re-check queue after await (flush may have enqueued).
            if (
              isArtifactResultQueued({
                userId,
                conversationId: expectedConversationId,
                artifactId,
                generationTaskId: taskId,
              })
            ) {
              continue;
            }

            const outcome = await coordinateArtifactResultSubmit({
              userId,
              conversationId: expectedConversationId,
              artifactId,
              generationTaskId: taskId,
              body,
              post: postResult,
              fetchArtifact: fetchArtifactAuthority,
            });
            // A's slots already updated even if UI switched to B.

            if (
              cancelled ||
              conversationIdRef.current !== expectedConversationId
            ) {
              continue;
            }

            if (outcome.kind === "success") {
              markReported(flightKey, reportKey, expectedConversationId);
              await refresh();
            } else if (outcome.kind === "fatal") {
              markReported(flightKey, reportKey, expectedConversationId);
              refreshSyncErrors();
            }
          } else if (status === "failed" || status === "cancelled") {
            const body = buildFailedArtifactResultBody({
              artifactId,
              generationTaskId: taskId,
              sourceUpdatedAt,
              task: { status, error: task.error },
            });

            if (
              isArtifactResultQueued({
                userId,
                conversationId: expectedConversationId,
                artifactId,
                generationTaskId: taskId,
              })
            ) {
              continue;
            }

            const outcome = await coordinateArtifactResultSubmit({
              userId,
              conversationId: expectedConversationId,
              artifactId,
              generationTaskId: taskId,
              body,
              post: postResult,
              fetchArtifact: fetchArtifactAuthority,
            });

            if (
              cancelled ||
              conversationIdRef.current !== expectedConversationId
            ) {
              continue;
            }

            if (outcome.kind === "success") {
              markReported(flightKey, reportKey, expectedConversationId);
              await refresh();
            } else if (outcome.kind === "fatal") {
              markReported(flightKey, reportKey, expectedConversationId);
              refreshSyncErrors();
            }
          }
        } catch {
          /* keep pending for next poll */
        }
      }
    };

    void tick();
    const id = window.setInterval(() => void tick(), 8000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [
    enabled,
    conversationId,
    artifacts,
    refresh,
    flushQueues,
    markReported,
    postResult,
    fetchArtifactAuthority,
    refreshSyncErrors,
  ]);

  const syncErrorByArtifactId = useMemo(() => {
    const map: Record<string, ArtifactResultSyncError> = {};
    for (const err of syncErrors) {
      map[err.artifactId] = err;
    }
    return map;
  }, [syncErrors]);

  return {
    artifacts,
    loading: initialLoading || refreshing,
    refresh,
    setArtifacts,
    syncErrorByArtifactId,
    retryArtifactSync,
  };
}
