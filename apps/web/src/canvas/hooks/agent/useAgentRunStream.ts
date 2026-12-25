"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { v4 as uuidv4 } from "uuid";
import { useQueryClient } from "@tanstack/react-query";
import {
  cancelAgentRun,
  consumeAgentSseStream,
  getAgentRun,
  openAgentRunStreamGet,
  openAgentRunStreamPost,
  resumeAgentInterrupt,
  type AgentApiError,
  type AgentMessage,
  type AgentRun,
  localizeStreamError,
  type AgentSseEvent,
  type CanvasContextV2,
  type ConfirmationRequiredPayload,
  type CreateRunSkillSelection,
  type CreateRunStreamBody,
} from "@canvas/lib/api/agent";
import { readClientLocale } from "@canvas/lib/i18n/client-locale";
import { agentQueryKeys } from "@canvas/hooks/agent/query-keys";
import {
  beginCancelling,
  canRequestStop,
  CANCEL_COMPENSATION_DELAYS_MS,
  commitCancelApiToState,
  commitCancelFailureToState,
  applyCancelCompensation,
  type CancelCommitOutcome,
  type CancelFailureCommitOutcome,
  type CancelGuard,
} from "@canvas/lib/agent/cancel-flow";
import { classifyResumeInterruptFailure } from "@canvas/lib/agent/resume-interrupt-error";
import {
  isOptionResumeLocked,
  settleResumeStreamAfterSnapshot,
} from "@canvas/lib/agent/resume-stream-settle";
import {
  parseHistoryAttachments,
  parseHistoryResources,
  parseHistorySkillSelection,
  parseHistorySubmittedNodes,
} from "@canvas/lib/agent/message-attachments";
import type { SubmittedMessageAttachment } from "@canvas/lib/agent/message-attachments";
import {
  createRunSendResult,
  markSendAttemptEnteredOutcomeUnknown,
  type CreateRunSendAttemptTracker,
  type CreateRunSendResult,
} from "@canvas/lib/agent/create-run-send-outcome";
import {
  computeRunSubmissionSignature,
  createPendingRunSubmission,
  isDefiniteCreateRunRejection,
  markPendingSubmissionOutcomeUnknown,
  resolveSendAgainstPending,
  type PendingRunSubmission,
} from "@canvas/lib/agent/pending-run-submission";
import {
  createEmptyRunStreamState,
  insertRunAnchoredMessage,
  insertRunFailureMessage,
  isSendBlocked,
  latestRunIdFromMessages,
  reduceRunStreamEvent,
  resolveRunSnapshotScope,
  runBelongsToConversation,
  runFailureMessageId,
  runFailureText,
  upsertProposedActionView,
  type AgentRunUiStatus,
  type ChatUiMessage,
  type ProposedActionView,
  type RunSnapshotScope,
  type RunStreamState,
} from "@canvas/lib/agent/run-stream-state";
import {
  buildGenerationParameterResumeResponse,
  filterValuesByCapabilityFields,
  makeStableResumeSignature,
  resolveSelectedModeFromForm,
  type ScalarValue,
} from "@canvas/lib/agent/generation-parameter-form";
import { buildAssetRolesFromAttachments } from "@canvas/lib/agent/generation-media-mode-client";
import type {
  GenerationMediaMode,
  GenerationParameterAttachmentView,
} from "@canvas/lib/api/agent/types";

export type { AgentRunUiStatus, ChatUiMessage, ProposedActionView, RunSnapshotScope };

type RunSnapshotApplication = {
  reconnect: boolean;
  ignored: boolean;
  scope: RunSnapshotScope;
};

export type RunSnapshotSyncResult = {
  run: AgentRun | null;
  scope: RunSnapshotScope;
};

export function useAgentRunStream(conversationId: string | null) {
  const qc = useQueryClient();
  const [state, setState] = useState<RunStreamState>(() =>
    createEmptyRunStreamState(conversationId),
  );
  const [resuming, setResuming] = useState(false);
  const [generationResumeOutcome, setGenerationResumeOutcome] = useState<
    "submitting" | "unknown" | null
  >(null);
  const [generationResumeLockedIntent, setGenerationResumeLockedIntent] = useState<
    "confirm" | "cancel" | null
  >(null);

  const stateRef = useRef(state);
  const abortRef = useRef<AbortController | null>(null);
  /** Interrupt id of an option resume already sent. Cleared on failure or conversation reset. */
  const resumeKeyUsedRef = useRef<string | null>(null);
  type PendingGenerationResumeSubmission = {
    conversationId: string;
    runId: string;
    interruptId: string;
    resumeIdempotencyKey: string;
    signature: string;
    intent: "confirm" | "cancel";
    values: Record<string, ScalarValue>;
    remember: boolean;
    outcome: "submitting" | "unknown";
  };
  const generationResumeSubmissionRef = useRef<PendingGenerationResumeSubmission | null>(null);
  /** Set before reconnect after generation-parameter confirm — enables auto exec in same session. */
  const generationParameterResumeReconnectRef = useRef(false);
  /**
   * Runs the user dismissed from the pending-action panel. Prevents GET/sync from
   * rehydrating proposedActions while the server cancel is still in flight / failed.
   */
  const dismissedAwaitingRunIdsRef = useRef(new Set<string>());
  /**
   * Capability-parameter interrupts the user already submitted. Prevents GET/SSE from
   * rehydrating the sticky form while long resume HTTP (creative stream) is still in flight.
   */
  const submittedCapabilityInterruptIdsRef = useRef(new Set<string>());
  const conversationIdRef = useRef(conversationId);
  const stopInFlightRef = useRef(false);
  /** Sync lock — React `resuming` state is too slow to block double-submit. */
  const capabilityResumeInFlightRef = useRef(false);
  /** Freeze idempotency key for the same capability-parameter payload (retry-safe). */
  const capabilityResumeKeyRef = useRef<{
    interruptId: string;
    signature: string;
    resumeIdempotencyKey: string;
  } | null>(null);
  const compensationTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** Per-conversation frozen Create Run payloads for outcome-unknown retries. */
  const pendingCreateRunByConversationRef = useRef<Map<string, PendingRunSubmission>>(new Map());
  const [createRunOutcomeUnknown, setCreateRunOutcomeUnknown] = useState(false);
  const [createRunBlockedMessage, setCreateRunBlockedMessage] = useState<string | null>(null);
  const tAgent = useTranslations("agentUi");
  const tAgentRef = useRef(tAgent);
  const locale = useLocale();
  const pageLocaleRef = useRef<"zh" | "en">(locale === "en" ? "en" : "zh");
  pageLocaleRef.current = locale === "en" ? "en" : "zh";
  useEffect(() => {
    tAgentRef.current = tAgent;
  }, [tAgent]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    conversationIdRef.current = conversationId;
    const pending = conversationId
      ? pendingCreateRunByConversationRef.current.get(conversationId)
      : undefined;
    setCreateRunOutcomeUnknown(pending?.phase === "outcome_unknown");
    setCreateRunBlockedMessage(null);
  }, [conversationId]);

  const syncCreateRunPendingUi = useCallback((conversationIdForUi: string | null) => {
    if (!conversationIdForUi) {
      setCreateRunOutcomeUnknown(false);
      return;
    }
    const pending = pendingCreateRunByConversationRef.current.get(conversationIdForUi);
    setCreateRunOutcomeUnknown(pending?.phase === "outcome_unknown");
  }, []);

  // When the server moves on to another generation interrupt (stale/consumed),
  // clear any local frozen resume submission state.
  useEffect(() => {
    const frozen = generationResumeSubmissionRef.current;
    if (!frozen) return;

    const curInterruptId = state.generationParameterInterruptId;
    const hasForm = Boolean(state.generationParameterForm);
    if (!curInterruptId || !hasForm) {
      generationResumeSubmissionRef.current = null;
      setGenerationResumeOutcome(null);
      setGenerationResumeLockedIntent(null);
      return;
    }

    if (String(curInterruptId) !== String(frozen.interruptId)) {
      generationResumeSubmissionRef.current = null;
      setGenerationResumeOutcome(null);
      setGenerationResumeLockedIntent(null);
    }
  }, [state.generationParameterForm, state.generationParameterInterruptId]);

  const clearCompensationTimers = useCallback(() => {
    for (const t of compensationTimersRef.current) {
      clearTimeout(t);
    }
    compensationTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearCompensationTimers();
      abortRef.current?.abort();
    };
  }, [clearCompensationTimers]);

  const patchState = useCallback((updater: (prev: RunStreamState) => RunStreamState) => {
    // Apply against stateRef synchronously so callers can trust commit helpers
    // without waiting for React to flush setState.
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  const closeSse = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const resetConversationLocal = useCallback((nextConversationId?: string | null) => {
    clearCompensationTimers();
    stopInFlightRef.current = false;
    dismissedAwaitingRunIdsRef.current.clear();
    submittedCapabilityInterruptIdsRef.current.clear();
    abortRef.current?.abort();
    abortRef.current = null;
    resumeKeyUsedRef.current = null;
    generationResumeSubmissionRef.current = null;
    capabilityResumeKeyRef.current = null;
    capabilityResumeInFlightRef.current = false;
    setGenerationResumeOutcome(null);
    setGenerationResumeLockedIntent(null);
    setResuming(false);
    if (nextConversationId !== undefined) {
      conversationIdRef.current = nextConversationId;
    }
    const empty = createEmptyRunStreamState(conversationIdRef.current);
    stateRef.current = empty;
    setState(empty);
  }, [clearCompensationTimers]);

  const handleEvent = useCallback(
    (event: AgentSseEvent) => {
      if (
        conversationIdRef.current &&
        stateRef.current.conversationId &&
        conversationIdRef.current !== stateRef.current.conversationId
      ) {
        return;
      }

      let shouldClose = false;
      patchState((prev) => {
        if (
          conversationIdRef.current &&
          prev.conversationId &&
          conversationIdRef.current !== prev.conversationId
        ) {
          return prev;
        }
        if (event.type === "confirmation.required") {
          const interruptId = String(
            (event.payload as { interruptId?: unknown } | undefined)?.interruptId ?? "",
          );
          if (
            interruptId &&
            submittedCapabilityInterruptIdsRef.current.has(interruptId)
          ) {
            shouldClose = true;
            return {
              ...prev,
              runStatus: "running",
              capabilityParameterForm: null,
              capabilityParameterInterruptId: null,
              capabilityParameterExpired: false,
              confirmation: null,
              error: null,
              closeStream: true,
            };
          }
        }
        const next = reduceRunStreamEvent(prev, event, {
          newMessageId: () => uuidv4(),
          locale: pageLocaleRef.current,
        });
        shouldClose = next.closeStream;
        return next;
      });
      if (shouldClose) {
        clearCompensationTimers();
        stopInFlightRef.current = false;
        closeSse();
      }
    },
    [clearCompensationTimers, closeSse, patchState],
  );

  const attachStream = useCallback(
    async (response: Response, runIdHint?: string) => {
      if (runIdHint) {
        patchState((prev) => ({ ...prev, activeRunId: runIdHint, runStatus: "running" }));
      } else {
        patchState((prev) => ({ ...prev, runStatus: "running", error: null }));
      }
      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      try {
        await consumeAgentSseStream(
          response.body!,
          { onEvent: handleEvent },
          controller.signal,
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        patchState((prev) => ({ ...prev, error: message }));
      }
    },
    [handleEvent, patchState],
  );

  /**
   * How far a fetched Run snapshot is allowed to reach:
   * - `current`: the Run in view — drives the full Run UI;
   * - `timeline_only`: an earlier Run of this conversation — its terminal fact reaches the
   *   timeline and nothing else, so the Run in view keeps its status and pending actions;
   * - `ignored`: another conversation — nothing is applied.
   */
  const applyRunSnapshot = useCallback(
    (
      run: AgentRun,
      expectedConversationId: string | null,
      options?: { refreshHistory?: boolean },
    ): RunSnapshotApplication => {
      const status = String(run.status);
      const runId = String(run.id);

      // Scope is decided here rather than by the caller: this runs after the GET resolved,
      // so stateRef is the only reading of "the Run in view" that cannot be stale. Both
      // activeRunId and the timeline are needed — during the window where a new Create Run
      // has been submitted but has not yet reported its id, only the timeline knows.
      const scope = resolveRunSnapshotScope({
        activeRunId: stateRef.current.activeRunId,
        snapshotRunId: runId,
        belongsToConversation: runBelongsToConversation(run, expectedConversationId),
        messages: stateRef.current.messages,
      });

      if (scope === "ignored") {
        return { reconnect: false, ignored: true, scope };
      }

      // An older Run of this conversation reaching a terminal state must not overwrite the
      // Run the user is watching. Its failure is still worth showing, so it goes to the
      // timeline next to its own turn and nothing else changes.
      if (scope === "timeline_only") {
        if (status === "failed") {
          patchState((prev) => ({
            ...prev,
            messages: insertRunFailureMessage(prev.messages, {
              runId,
              content: runFailureText({ message: run.errorMessage }, pageLocaleRef.current),
              messageId: runFailureMessageId(runId),
            }),
          }));
        }
        return { reconnect: false, ignored: false, scope: "timeline_only" };
      }

      if (status === "cancel_requested") {
        patchState((prev) => ({
          ...prev,
          activeRunId: runId,
          runStatus: "cancelling",
          confirmation: null,
          generationParameterForm: null,
          generationParameterInterruptId: null,
          generationParameterExpired: false,
          capabilityParameterForm: null,
          capabilityParameterInterruptId: null,
          capabilityParameterExpired: false,
          plan: run.plan ?? prev.plan,
        }));
        return { reconnect: true, ignored: false, scope: "current" };
      }

      if (
        status === "completed" ||
        status === "failed" ||
        status === "cancelled" ||
        status === "partially_completed"
      ) {
        clearCompensationTimers();
        stopInFlightRef.current = false;
        dismissedAwaitingRunIdsRef.current.delete(runId);
        patchState((prev) => ({
          ...prev,
          activeRunId: runId,
          runStatus:
            status === "partially_completed" ? "completed" : (status as AgentRunUiStatus),
          confirmation: null,
          generationParameterForm: null,
          generationParameterInterruptId: null,
          generationParameterExpired: false,
          capabilityParameterForm: null,
          capabilityParameterInterruptId: null,
          capabilityParameterExpired: false,
          proposedActions: [],
          plan: run.plan ?? null,
          // Historical failures belong in message history, not a sticky footer.
          error: null,
          // Same placement and idempotency as SSE `run.failed`: an action result that
          // only resolves after the reply ended reaches the UI through this path.
          messages:
            status === "failed"
              ? insertRunFailureMessage(prev.messages, {
                  runId,
                  content: runFailureText({ message: run.errorMessage }, pageLocaleRef.current),
                  messageId: runFailureMessageId(runId),
                })
              : prev.messages,
        }));
        // Settlement bubbles are written while SSE is already closed at
        // awaiting_action_result — refresh history so restoreFromHistory picks them up.
        // Restore itself must not invalidate: that refetch calls restore again, which
        // wipes the thread and reinserts the failure, so the list and scrollbar jump.
        const cid = conversationIdRef.current;
        if (cid && options?.refreshHistory !== false) {
          void qc.invalidateQueries({ queryKey: agentQueryKeys.messages(cid) });
        }
        return { reconnect: false, ignored: false, scope: "current" };
      }

      if (status === "awaiting_input") {
        const pending = run.pendingInterrupt;
        const expired = Boolean(pending?.expired);
        const interruptType = pending?.interruptType
          ? String(pending.interruptType)
          : null;
        const hasCapabilityForm = Boolean(
          (pending as { capabilityParameterForm?: unknown }).capabilityParameterForm,
        );
        // Legacy GenerationParameterCard removed — only capability tabs are shown.
        const isCapabilityParameter = hasCapabilityForm;

        if (!pending || (expired && !isCapabilityParameter)) {
          patchState((prev) => ({
            ...prev,
            activeRunId: runId,
            runStatus: "idle",
            confirmation: null,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            capabilityParameterForm: null,
            capabilityParameterInterruptId: null,
            capabilityParameterExpired: false,
            error: tAgentRef.current(expired ? "errors.confirmExpired" : "errors.confirmStale"),
          }));
          return { reconnect: false, ignored: false, scope: "current" };
        }

        if (isCapabilityParameter) {
          const form = (pending as {
            capabilityParameterForm: NonNullable<
              ConfirmationRequiredPayload["capabilityParameterForm"]
            >;
          }).capabilityParameterForm;
          const interruptId = String(pending.interruptId);
          if (submittedCapabilityInterruptIdsRef.current.has(interruptId)) {
            patchState((prev) => ({
              ...prev,
              activeRunId: runId,
              runStatus: "running",
              confirmation: null,
              error: null,
              capabilityParameterForm: null,
              capabilityParameterInterruptId: null,
              capabilityParameterExpired: false,
              generationParameterForm: null,
              generationParameterInterruptId: null,
              generationParameterExpired: false,
              plan: run.plan ?? prev.plan,
            }));
            return { reconnect: true, ignored: false, scope: "current" };
          }
          patchState((prev) => {
            // Cancel is in flight. A stale awaiting_input snapshot must not pop the card back.
            if (prev.runStatus === "cancelling") {
              return { ...prev, activeRunId: runId, plan: run.plan ?? prev.plan };
            }
            return {
            ...prev,
            activeRunId: runId,
            runStatus: "awaiting_input",
            confirmation: null,
            error: null,
            capabilityParameterForm: form,
            capabilityParameterInterruptId: interruptId,
            capabilityParameterExpired: expired,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            plan: run.plan ?? prev.plan,
            };
          });
          return { reconnect: false, ignored: false, scope: "current" };
        }

        const confirmation: ConfirmationRequiredPayload = {
          ...(pending as Record<string, unknown>),
          interruptId: String(pending.interruptId),
          question: String(pending.question ?? tAgentRef.current("confirm.fallback")),
          options: (pending.options as ConfirmationRequiredPayload["options"]) ?? null,
          expiresAt: pending.expiresAt ? String(pending.expiresAt) : undefined,
          actions: (run.pendingActions as ConfirmationRequiredPayload["actions"]) ?? [],
          interruptType: interruptType ?? undefined,
        };
        patchState((prev) => {
          let messages = prev.messages;
          const batch = (pending as { generationBatch?: unknown }).generationBatch;
          if (
            batch &&
            typeof batch === "object" &&
            (batch as { schemaVersion?: unknown }).schemaVersion ===
              "generation_batch_confirm_1" &&
            typeof (batch as { batchId?: unknown }).batchId === "string"
          ) {
            const batchId = String((batch as { batchId: string }).batchId);
            const already = messages.some(
              (m) =>
                m.id === `batch-confirm:${batchId}` ||
                (m.structuredContent &&
                  typeof m.structuredContent === "object" &&
                  (m.structuredContent as { batchId?: unknown }).batchId === batchId),
            );
            if (!already) {
              messages = [
                ...messages,
                {
                  id: `batch-confirm:${batchId}`,
                  role: "assistant" as const,
                  content: confirmation.question,
                  runId,
                  structuredContent: batch,
                  createdAt: new Date().toISOString(),
                },
              ];
            }
          }
          return {
            ...prev,
            activeRunId: runId,
            runStatus: "awaiting_input",
            confirmation,
            error: null,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            capabilityParameterForm: null,
            capabilityParameterInterruptId: null,
            capabilityParameterExpired: false,
            plan: run.plan ?? prev.plan,
            messages,
          };
        });
        return { reconnect: false, ignored: false, scope: "current" };
      }

      if (status === "awaiting_action_result") {
        if (dismissedAwaitingRunIdsRef.current.has(runId)) {
          patchState((prev) => ({
            ...prev,
            activeRunId: runId,
            runStatus: "cancelled",
            proposedActions: [],
            confirmation: null,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            capabilityParameterForm: null,
            capabilityParameterInterruptId: null,
            capabilityParameterExpired: false,
            plan: run.plan ?? prev.plan,
          }));
          return { reconnect: false, ignored: false, scope: "current" };
        }
        const actions = Array.isArray(run.actions) ? run.actions : [];
        const fromSnapshot: ProposedActionView[] = actions.map((a) => ({
          actionId: String(a.actionId),
          type: String(a.type),
          requiresConfirmation: Boolean(a.requiresConfirmation),
          canvasId: typeof a.canvasId === "string" ? a.canvasId : null,
          idempotencyKey:
            typeof a.idempotencyKey === "string" ? a.idempotencyKey : undefined,
          payload: (a.payloadSummary as Record<string, unknown>) ?? undefined,
          status: String(a.status ?? ""),
          retryAvailable: Boolean(a.retryAvailable),
          latestExecutionStatus:
            a.latestExecutionStatus != null ? String(a.latestExecutionStatus) : null,
          latestExecutionId:
            a.latestExecutionId != null ? String(a.latestExecutionId) : null,
          latestAttemptNo:
            typeof a.latestAttemptNo === "number" ? a.latestAttemptNo : null,
          errorCode: a.errorCode != null ? String(a.errorCode) : null,
          errorMessage: a.errorMessage != null ? String(a.errorMessage) : null,
          expiresAt: a.expiresAt != null ? String(a.expiresAt) : null,
        }));
        const resumeReconnect = generationParameterResumeReconnectRef.current;
        if (resumeReconnect) {
          generationParameterResumeReconnectRef.current = false;
        }
        patchState((prev) => {
          let proposedActions = [...prev.proposedActions];
          for (const row of fromSnapshot) {
            proposedActions = upsertProposedActionView(proposedActions, row);
          }
          const pendingCount = proposedActions.filter(
            (row) => String(row.status ?? "pending_execution") !== "succeeded",
          ).length;
          return {
            ...prev,
            activeRunId: runId,
            runStatus: "awaiting_action_result",
            proposedActions,
            liveActionProposeCount:
              resumeReconnect && pendingCount > 0
                ? Math.max(prev.liveActionProposeCount, 1)
                : prev.liveActionProposeCount,
            confirmation: null,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            capabilityParameterForm: null,
            capabilityParameterInterruptId: null,
            capabilityParameterExpired: false,
            plan: run.plan ?? prev.plan,
          };
        });
        return { reconnect: false, ignored: false, scope: "current" };
      }

      patchState((prev) => ({
        ...prev,
        activeRunId: runId,
        runStatus: "running",
        confirmation: null,
        generationParameterForm: null,
        generationParameterInterruptId: null,
        generationParameterExpired: false,
        capabilityParameterForm: null,
        capabilityParameterInterruptId: null,
        capabilityParameterExpired: false,
        plan: run.plan ?? prev.plan,
      }));
      return { reconnect: true, ignored: false, scope: "current" };
    },
    [clearCompensationTimers, patchState, qc],
  );

  const reconnect = useCallback(
    async (runId: string, after?: number) => {
      const expectedCid = conversationIdRef.current;
      const afterSeq = after ?? stateRef.current.lastSequence;
      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      try {
        const run = await getAgentRun(runId);
        if (conversationIdRef.current !== expectedCid) return;
        const { reconnect: shouldStream, ignored } = applyRunSnapshot(run, expectedCid);
        if (ignored || !shouldStream) return;
        if (conversationIdRef.current !== expectedCid) return;
        const response = await openAgentRunStreamGet(runId, afterSeq, controller.signal);
        await consumeAgentSseStream(
          response.body!,
          { onEvent: handleEvent },
          controller.signal,
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        patchState((prev) => ({
          ...prev,
          error: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [applyRunSnapshot, handleEvent, patchState],
  );

  const restoreFromHistory = useCallback(
    async (history: AgentMessage[]) => {
      const expectedCid = conversationIdRef.current;
      clearCompensationTimers();
      stopInFlightRef.current = false;
      const mapped: ChatUiMessage[] = history.map((m) => {
        const structured = m.structuredContent ?? m.structured_content;
        const historyAttachments = parseHistoryAttachments(structured);
        const resources = parseHistoryResources(structured);
        const submittedNodes = parseHistorySubmittedNodes(structured);
        const skillSelection = parseHistorySkillSelection(structured);
        return {
          id: String(m.id),
          role: String(m.role ?? "").trim().toLowerCase() === "user" ? "user" : "assistant",
          content: String(m.content ?? ""),
          runId: m.runId ? String(m.runId) : undefined,
          ...(typeof m.createdAt === "string" && m.createdAt.trim()
            ? { createdAt: m.createdAt }
            : {}),
          ...(structured != null ? { structuredContent: structured } : {}),
          ...(historyAttachments.length > 0
            ? {
                attachments: historyAttachments.map((a) => ({
                  attachmentId: a.attachmentId,
                  assetId: a.assetId,
                  mediaType: a.mediaType,
                  displayName: a.displayName,
                  order: a.order,
                  source: a.source,
                  ...(a.requestedRole ? { requestedRole: a.requestedRole } : {}),
                  ...(a.sourceNodeId ? { sourceNodeId: a.sourceNodeId } : {}),
                })),
              }
            : {}),
          ...(submittedNodes.length > 0 ? { submittedNodes } : {}),
          ...(skillSelection ? { skillSelection } : {}),
          ...(resources.length > 0 ? { resources } : {}),
        };
      });
      const publishHistory = () => {
        patchState(() => ({
          ...createEmptyRunStreamState(expectedCid),
          messages: mapped,
          conversationId: expectedCid,
        }));
      };

      const runId = latestRunIdFromMessages(mapped);
      if (!runId || !expectedCid) {
        publishHistory();
        return;
      }
      try {
        const run = await getAgentRun(runId);
        if (conversationIdRef.current !== expectedCid) return;
        // Publish history and the run snapshot in one turn. Painting history first
        // removes the failure line, then the snapshot puts it back, and the thread jumps.
        publishHistory();
        const { reconnect: shouldStream, ignored } = applyRunSnapshot(run, expectedCid, {
          refreshHistory: false,
        });
        if (ignored || !shouldStream) return;
        await reconnect(runId, 0);
      } catch (err) {
        if (conversationIdRef.current !== expectedCid) return;
        publishHistory();
        const apiErr = err as AgentApiError;
        patchState((prev) => ({
          ...prev,
          error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.restoreFailed"),
        }));
      }
    },
    [applyRunSnapshot, clearCompensationTimers, patchState, reconnect],
  );

  const scheduleCancelCompensation = useCallback(
    (guard: CancelGuard) => {
      clearCompensationTimers();
      for (const delay of CANCEL_COMPENSATION_DELAYS_MS) {
        const timer = setTimeout(() => {
          void (async () => {
            const current = stateRef.current;
            if (current.runStatus !== "cancelling") return;
            if (
              current.conversationId !== guard.conversationId ||
              current.activeRunId !== guard.runId
            ) {
              return;
            }
            try {
              const run = await getAgentRun(guard.runId);
              const applied = applyCancelCompensation(run, guard, {
                conversationId: conversationIdRef.current,
                activeRunId: stateRef.current.activeRunId,
                runStatus: stateRef.current.runStatus,
              });
              if (applied.ignored) return;
              if (stateRef.current.runStatus !== "cancelling") return;
              if (stateRef.current.activeRunId !== guard.runId) return;
              if (conversationIdRef.current !== guard.conversationId) return;

              patchState((prev) => {
                if (prev.runStatus !== "cancelling") return prev;
                if (prev.activeRunId !== guard.runId) return prev;
                const nextStatus = applied.nextStatus;
                if (
                  nextStatus === "cancelled" ||
                  nextStatus === "completed" ||
                  nextStatus === "failed"
                ) {
                  return {
                    ...prev,
                    runStatus: nextStatus,
                    proposedActions: [],
                    error: null,
                  };
                }
                return {
                  ...prev,
                  runStatus: nextStatus,
                  error: null,
                };
              });
              if (applied.closeStream) {
                clearCompensationTimers();
                stopInFlightRef.current = false;
                closeSse();
              }
            } catch {
              /* keep waiting for SSE */
            }
          })();
        }, delay);
        compensationTimersRef.current.push(timer);
      }
    },
    [clearCompensationTimers, closeSse, patchState],
  );

  const sendMessage = useCallback(
    async (params: {
      content: string;
      /** Required Create Run canvas identity (frozen into pending body). */
      canvasId: string;
      canvasContext: CanvasContextV2 | null;
      conversationId?: string;
      attachments?: SubmittedMessageAttachment[];
      skillSelection?: CreateRunSkillSelection | null;
      /** POST the frozen body for this conversation; ignore live signature mismatches. */
      forceRetryFrozen?: boolean;
      /**
       * Optimistic chat bubble extras (preview URLs / skill name).
       * Display only — never sent as Create Run authority.
       */
      optimisticDisplay?: {
        attachments?: ChatUiMessage["attachments"];
        submittedNodes?: ChatUiMessage["submittedNodes"];
        skillSelection?: ChatUiMessage["skillSelection"];
      };
      /** Reuse ids from Composer batch freeze so cleanup registry aligns with pending submission. */
      clientRequestId?: string;
      clientMessageId?: string;
      /** Synchronous flag — set before outcome_unknown is committed for this attempt. */
      sendAttemptTracker?: CreateRunSendAttemptTracker;
      /**
       * Phase 1 of the send contract: the server accepted the request and created the
       * Run. Fired at most once per call, only after a successful POST and always before
       * the SSE stream is consumed, so callers can release frozen UI without waiting for
       * execution to finish. Throwing here cannot re-arm or re-POST the submission.
       */
      onAccepted?: () => void;
    }): Promise<CreateRunSendResult> => {
      const cid = params.conversationId ?? conversationId;
      if (!cid) return createRunSendResult("definite_failure");

      const touchOutcomeUnknown = () => {
        if (params.sendAttemptTracker) {
          markSendAttemptEnteredOutcomeUnknown(params.sendAttemptTracker);
        }
      };

      clearCompensationTimers();
      stopInFlightRef.current = false;
      setCreateRunBlockedMessage(null);

      let clientContext: PendingRunSubmission["clientContext"];
      try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (timezone) {
          clientContext = {
            timezone,
            locale: readClientLocale(window.location.pathname),
          };
        }
      } catch {
        clientContext = undefined;
      }

      const existing = pendingCreateRunByConversationRef.current.get(cid) ?? null;

      let pending: PendingRunSubmission;
      let isRetry = false;

      if (params.forceRetryFrozen) {
        // Explicit frozen retry only: reuse pending.canvasId + pending.body as-is.
        // Do not re-read the live canvas or rebuild the Create Run payload.
        if (
          !existing ||
          (existing.phase !== "outcome_unknown" && existing.phase !== "submitting")
        ) {
          setCreateRunBlockedMessage(tAgentRef.current("errors.nothingToRetry"));
          return createRunSendResult("definite_failure", tAgentRef.current("errors.nothingToRetry"));
        }
        isRetry = true;
        pending = { ...existing, phase: "submitting" };
        pendingCreateRunByConversationRef.current.set(cid, pending);
        touchOutcomeUnknown();
      } else {
        const attachments = params.attachments ?? [];
        const skillSelection =
          params.skillSelection === undefined ? null : params.skillSelection;
        const clientMessageIdForSig =
          existing?.phase === "outcome_unknown"
            ? existing.clientMessageId
            : (params.clientMessageId ?? uuidv4());
        // Normal send: always hash this attempt's canvasId so a canvas switch
        // (same text, no nodes) yields blocked_payload_changed — never substitute
        // existing.canvasId. Frozen canvasId/body are only reused via forceRetryFrozen.
        const signature = computeRunSubmissionSignature({
          conversationId: cid,
          clientMessageId: clientMessageIdForSig,
          content: params.content,
          canvasId: params.canvasId,
          canvasContext: params.canvasContext,
          attachments,
          skillSelection,
        });

        const decision = resolveSendAgainstPending({
          pending: existing,
          conversationId: cid,
          signature,
        });

        if (decision.action === "blocked_payload_changed") {
          const blockedMessage = tAgentRef.current("errors.payloadChanged");
          setCreateRunBlockedMessage(blockedMessage);
          patchState((prev) => ({
            ...prev,
            error: blockedMessage,
          }));
          syncCreateRunPendingUi(cid);
          touchOutcomeUnknown();
          return createRunSendResult("outcome_unknown", decision.message);
        }

        if (
          decision.action === "new" &&
          isSendBlocked(stateRef.current.runStatus, resuming)
        ) {
          return createRunSendResult("definite_failure");
        }

        if (decision.action === "retry") {
          isRetry = true;
          pending = {
            ...decision.pending,
            phase: "submitting",
          };
          pendingCreateRunByConversationRef.current.set(cid, pending);
          touchOutcomeUnknown();
        } else {
          const clientRequestId = params.clientRequestId ?? uuidv4();
          const clientMessageId = params.clientMessageId ?? clientMessageIdForSig;
          pending = createPendingRunSubmission({
            conversationId: cid,
            clientRequestId,
            clientMessageId,
            content: params.content,
            canvasId: params.canvasId,
            canvasContext: params.canvasContext,
            attachments,
            skillSelection,
            clientContext,
          });
          pendingCreateRunByConversationRef.current.set(cid, pending);

          const display = params.optimisticDisplay;
          const userMsg: ChatUiMessage = {
            id: clientMessageId,
            role: "user",
            content: params.content,
            clientMessageId,
            createdAt: new Date().toISOString(),
            ...(display?.attachments?.length
              ? { attachments: display.attachments }
              : {}),
            ...(display?.submittedNodes?.length
              ? { submittedNodes: display.submittedNodes }
              : {}),
            ...(display?.skillSelection
              ? { skillSelection: display.skillSelection }
              : {}),
          };
          patchState((prev) => ({
            ...prev,
            conversationId: cid,
            messages: [...prev.messages, userMsg],
            streamingText: "",
            confirmation: null,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            capabilityParameterForm: null,
            capabilityParameterInterruptId: null,
            capabilityParameterExpired: false,
            proposedActions: [],
            error: null,
            runStatus: "running",
            activeRunId: null,
            seenSequences: new Set(),
            seenActionIds: new Set(),
            lastSequence: 0,
          }));
        }
      }

      if (isRetry) {
        patchState((prev) => ({
          ...prev,
          conversationId: cid,
          error: null,
          runStatus: "running",
        }));
      }

      syncCreateRunPendingUi(cid);

      let accepted = false;
      try {
        const response = await openAgentRunStreamPost(
          pending.body as unknown as CreateRunStreamBody,
        );
        // HTTP accepted → freeze consumed; SSE reconnect must never re-POST create.
        accepted = true;
        pendingCreateRunByConversationRef.current.delete(cid);
        setCreateRunOutcomeUnknown(false);
        setCreateRunBlockedMessage(null);
        syncCreateRunPendingUi(cid);

        // Phase 1 done. Isolated from the send flow: a listener that throws must not be
        // mistaken for a transport failure, which would re-arm the pending submission.
        try {
          params.onAccepted?.();
        } catch {
          // Listener-local problem; the Run is accepted either way.
        }

        await attachStream(response);
        void qc.invalidateQueries({ queryKey: agentQueryKeys.messages(cid) });
        void qc.invalidateQueries({ queryKey: agentQueryKeys.conversation(cid) });
        return createRunSendResult("success");
      } catch (err) {
        const apiErr = err as AgentApiError;
        if (accepted) {
          // Failure while consuming the stream, not while submitting. The Run was
          // accepted, so the send outcome stays `success`: never re-arm a pending
          // submission and never make the caller restore the composer body.
          patchState((prev) => ({
            ...prev,
            runStatus: "failed",
            error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.disconnected"),
          }));
          syncCreateRunPendingUi(cid);
          return createRunSendResult("success");
        }
        if (isDefiniteCreateRunRejection(err)) {
          pendingCreateRunByConversationRef.current.delete(cid);
          setCreateRunOutcomeUnknown(false);
          setCreateRunBlockedMessage(null);
          patchState((prev) => ({
            ...prev,
            runStatus: "failed",
            error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.sendFailed"),
          }));
          syncCreateRunPendingUi(cid);
          return createRunSendResult(
            "definite_failure",
            localizeStreamError(tAgentRef.current, apiErr?.message, "errors.sendFailed"),
          );
        }

        const unknown = markPendingSubmissionOutcomeUnknown(pending);
        pendingCreateRunByConversationRef.current.set(cid, unknown);
        touchOutcomeUnknown();
        setCreateRunOutcomeUnknown(true);
        syncCreateRunPendingUi(cid);
        patchState((prev) => ({
          ...prev,
          runStatus: "failed",
          error: tAgentRef.current("errors.sendUnknown"),
        }));
        return createRunSendResult("outcome_unknown", tAgentRef.current("errors.sendUnknown"));
      }
    },
    [
      attachStream,
      clearCompensationTimers,
      conversationId,
      patchState,
      qc,
      resuming,
      syncCreateRunPendingUi,
    ],
  );

  const retryPendingCreateRun = useCallback(
    async (
      forConversationId?: string | null,
      sendAttemptTracker?: CreateRunSendAttemptTracker,
      onAccepted?: () => void,
    ): Promise<CreateRunSendResult> => {
      const cid = forConversationId ?? conversationId;
      if (!cid) return createRunSendResult("definite_failure");
      const pending = pendingCreateRunByConversationRef.current.get(cid);
      if (!pending || pending.phase !== "outcome_unknown") {
        return createRunSendResult("definite_failure", tAgentRef.current("errors.nothingToRetry"));
      }
      return sendMessage({
        content: pending.content,
        canvasId: pending.canvasId,
        canvasContext: pending.canvasContext,
        conversationId: cid,
        attachments: pending.attachments,
        skillSelection: pending.skillSelection,
        forceRetryFrozen: true,
        sendAttemptTracker,
        onAccepted,
      });
    },
    [conversationId, sendMessage],
  );

  const getPendingCreateRunSubmission = useCallback(
    (forConversationId?: string | null): PendingRunSubmission | null => {
      const cid = forConversationId ?? conversationId;
      if (!cid) return null;
      return pendingCreateRunByConversationRef.current.get(cid) ?? null;
    },
    [conversationId],
  );

  const clearPendingCreateRunSubmission = useCallback(
    (forConversationId?: string | null) => {
      const cid = forConversationId ?? conversationId;
      if (!cid) return;
      pendingCreateRunByConversationRef.current.delete(cid);
      if (cid === conversationId) {
        setCreateRunOutcomeUnknown(false);
        setCreateRunBlockedMessage(null);
      }
    },
    [conversationId],
  );

  const stop = useCallback(async () => {
    const snapshot = stateRef.current;
    if (!canRequestStop(snapshot.runStatus, snapshot.activeRunId)) {
      return;
    }
    if (stopInFlightRef.current || snapshot.runStatus === "cancelling") {
      return;
    }

    const runId = snapshot.activeRunId!;
    const guard: CancelGuard = {
      conversationId: snapshot.conversationId,
      runId,
    };
    const previousStatus = snapshot.runStatus;
    stopInFlightRef.current = true;
    // Keep SSE open — do not abort before Cancel API.
    patchState((prev) => beginCancelling(prev));

    try {
      const result = await cancelAgentRun(runId, "user_cancel");
      // Commit decision inside the updater (same prev used for the write).
      // Side effects use the returned `outcome`, never a post-setState stateRef read.
      const commitHolder: { outcome: CancelCommitOutcome } = {
        outcome: { applied: false, next: stateRef.current },
      };
      patchState((prev) => {
        commitHolder.outcome = commitCancelApiToState(prev, result, guard);
        return commitHolder.outcome.next;
      });
      const outcome = commitHolder.outcome;

      if (!outcome.applied) {
        stopInFlightRef.current = false;
        return;
      }

      if (outcome.closeStream) {
        clearCompensationTimers();
        stopInFlightRef.current = false;
        closeSse();
        return;
      }

      if (outcome.scheduleCompensation) {
        scheduleCancelCompensation(guard);
      }
      // SSE remains the primary path for run.cancelled.
      stopInFlightRef.current = false;
    } catch (err) {
      const apiErr = err as AgentApiError;
      const message = localizeStreamError(tAgentRef.current, apiErr?.message, "errors.stopFailed");
      const failureHolder: { outcome: CancelFailureCommitOutcome } = {
        outcome: { applied: false, next: stateRef.current },
      };
      patchState((prev) => {
        failureHolder.outcome = commitCancelFailureToState(
          prev,
          previousStatus,
          message,
        );
        return failureHolder.outcome.next;
      });
      stopInFlightRef.current = false;
      // Keep SSE connected when still cancelling / running; do not touch terminals.
    }
  }, [clearCompensationTimers, closeSse, patchState, scheduleCancelCompensation]);

  /**
   * Fetch a Run and apply it. The scope is resolved against the state that exists once
   * the request has resolved, so a Run that stopped being the current one while the GET
   * was in flight comes back as `timeline_only` rather than as an authoritative update.
   */
  const syncRunSnapshot = useCallback(
    async (runId: string): Promise<RunSnapshotSyncResult> => {
      const expectedCid = conversationIdRef.current;
      try {
        const run = await getAgentRun(runId);
        if (conversationIdRef.current !== expectedCid) {
          return { run: null, scope: "ignored" };
        }
        const applied = applyRunSnapshot(run, expectedCid);
        if (applied.scope === "ignored") return { run: null, scope: "ignored" };
        return { run, scope: applied.scope };
      } catch {
        return { run: null, scope: "ignored" };
      }
    },
    [applyRunSnapshot],
  );

  /**
   * Dismiss sticky pending-action UI for the current run.
   * Optimistically clears proposedActions + marks cancelled so the merge effect
   * cannot revive the card while Cancel API / sync catch up.
   */
  const dismissAwaitingActions = useCallback(
    async (reason = "user_cancelled_pending_actions") => {
      const snapshot = stateRef.current;
      const runId = snapshot.activeRunId;
      const previous = {
        runStatus: snapshot.runStatus,
        proposedActions: snapshot.proposedActions,
        confirmation: snapshot.confirmation,
        generationParameterForm: snapshot.generationParameterForm,
        generationParameterInterruptId: snapshot.generationParameterInterruptId,
        generationParameterExpired: snapshot.generationParameterExpired,
        capabilityParameterForm: snapshot.capabilityParameterForm,
        capabilityParameterInterruptId: snapshot.capabilityParameterInterruptId,
        capabilityParameterExpired: snapshot.capabilityParameterExpired,
      };
      if (runId) {
        dismissedAwaitingRunIdsRef.current.add(runId);
      }
      closeSse();
      patchState((prev) => ({
        ...prev,
        runStatus: "cancelled",
        proposedActions: [],
        confirmation: null,
        generationParameterForm: null,
        generationParameterInterruptId: null,
        generationParameterExpired: false,
        capabilityParameterForm: null,
        capabilityParameterInterruptId: null,
        capabilityParameterExpired: false,
        error: null,
        streamingText: "",
      }));
      if (!runId) return { ok: true as const };
      try {
        await cancelAgentRun(runId, reason);
      } catch (err) {
        const apiErr = err as AgentApiError;
        // Cancel not confirmed by server: roll back optimistic local terminal state.
        if (runId) {
          dismissedAwaitingRunIdsRef.current.delete(runId);
        }
        patchState((prev) => ({
          ...prev,
          ...previous,
          error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.cancelRequestFailed"),
        }));
        return {
          ok: false as const,
          error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.cancelFailed"),
        };
      }
      await syncRunSnapshot(runId);
      return { ok: true as const };
    },
    [closeSse, patchState, syncRunSnapshot],
  );

  const resume = useCallback(
    async (
      optionId: string,
      edits?: Array<{ variantIndex: number; prompt: string; durationSeconds?: number }>,
    ) => {
      const { activeRunId, confirmation } = stateRef.current;
      const interruptId = confirmation?.interruptId;
      if (!activeRunId || !interruptId || resuming) return;
      // Per interrupt, not per conversation. The previous card's success must not
      // swallow 确认提交 on the next batch in the same chat.
      if (isOptionResumeLocked(resumeKeyUsedRef.current, interruptId)) return;
      const resumeIdempotencyKey = uuidv4();
      resumeKeyUsedRef.current = interruptId;
      setResuming(true);
      patchState((prev) => ({ ...prev, error: null }));
      try {
        await resumeAgentInterrupt(activeRunId, interruptId, {
          resumeIdempotencyKey,
          response: {
            kind: "option",
            optionId,
            ...(edits && edits.length > 0 ? { edits } : {}),
          },
        });
        patchState((prev) => ({ ...prev, confirmation: null }));
        await reconnect(activeRunId, stateRef.current.lastSequence);
      } catch (err) {
        if (resumeKeyUsedRef.current === interruptId) {
          resumeKeyUsedRef.current = null;
        }
        const apiErr = err as AgentApiError;
        const kind = classifyResumeInterruptFailure({
          code: apiErr?.code,
          message: apiErr?.message,
          status: apiErr?.status,
        });
        if (kind === "expired" || kind === "already_closed" || kind === "already_consumed") {
          patchState((prev) => ({
            ...prev,
            confirmation: null,
            error: null,
          }));
          try {
            await syncRunSnapshot(activeRunId);
          } catch {
            /* ignore */
          }
          return;
        }
        patchState((prev) => ({
          ...prev,
          error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.confirmFailed"),
        }));
      } finally {
        setResuming(false);
      }
    },
    [patchState, reconnect, resuming, syncRunSnapshot],
  );

  const resumeGenerationParameters = useCallback(
    async (
      intent: "confirm" | "cancel",
      values: Record<string, ScalarValue>,
      remember: boolean,
      selectedMode?: GenerationMediaMode,
      attachments?: GenerationParameterAttachmentView[],
    ) => {
      const snapshot = stateRef.current;
      const { activeRunId, generationParameterInterruptId, generationParameterForm } = snapshot;
      if (!activeRunId || !generationParameterInterruptId || !generationParameterForm) return;
      if (resuming) return;

      const currentConversationId = conversationIdRef.current ?? snapshot.conversationId;
      if (!currentConversationId) return;

      // If we already have a frozen submission (unknown outcome), we must not allow
      // intent switching or payload changes.
      const frozen = generationResumeSubmissionRef.current;
      const interruptId = generationParameterInterruptId;

      const filteredValues =
        intent === "cancel"
          ? {}
          : filterValuesByCapabilityFields({
              fields: generationParameterForm.fields,
              values,
            });
      const normalizedRemember = intent === "cancel" ? false : remember;
      const effectiveMode =
        intent === "cancel"
          ? undefined
          : resolveSelectedModeFromForm(generationParameterForm, selectedMode);
      if (intent === "confirm" && !effectiveMode) return;
      const assetRoles =
        intent === "cancel" || !attachments?.length
          ? undefined
          : buildAssetRolesFromAttachments(attachments);
      const signature = makeStableResumeSignature({
        interruptId,
        intent,
        remember: normalizedRemember,
        values: filteredValues,
        selectedMode: effectiveMode,
        assetRoles,
      });

      // Freeze rule:
      // - same intent only
      // - same payload/signature only
      if (frozen && frozen.interruptId === interruptId) {
        if (frozen.intent !== intent) return;
        if (frozen.signature !== signature) return;
      }

      const submissionToUse: PendingGenerationResumeSubmission =
        frozen && frozen.interruptId === interruptId
          ? frozen
          : ({
              conversationId: currentConversationId,
              runId: activeRunId,
              interruptId,
              resumeIdempotencyKey: uuidv4(),
              signature,
              intent,
              values: filteredValues,
              remember: normalizedRemember,
              ...(intent === "confirm" && effectiveMode
                ? { selectedMode: effectiveMode, assetRoles }
                : {}),
              outcome: "submitting",
            }) satisfies PendingGenerationResumeSubmission;

      // Update frozen submission for first click / retry (in retry we keep resumeIdempotencyKey).
      generationResumeSubmissionRef.current = submissionToUse;
      setGenerationResumeOutcome("submitting");
      setGenerationResumeLockedIntent(intent);

      setResuming(true);
      patchState((prev) => ({ ...prev, error: null }));

      try {
        await resumeAgentInterrupt(activeRunId, interruptId, {
          resumeIdempotencyKey: submissionToUse.resumeIdempotencyKey,
          response: buildGenerationParameterResumeResponse({
            formId: generationParameterForm.formId,
            intent,
            values: submissionToUse.intent === "cancel" ? {} : submissionToUse.values,
            remember: submissionToUse.intent === "cancel" ? false : submissionToUse.remember,
            ...(intent === "confirm" && effectiveMode
              ? { selectedMode: effectiveMode, assetRoles }
              : {}),
          }),
        });

        if (intent === "confirm") {
          generationParameterResumeReconnectRef.current = true;
        }
        // Once we reconnect, SSE/GET will update generationParameterForm and we should clear freeze.
        await reconnect(activeRunId, stateRef.current.lastSequence);
        generationResumeSubmissionRef.current = null;
        setGenerationResumeOutcome(null);
        setGenerationResumeLockedIntent(null);
      } catch (err) {
        const apiErr = err as AgentApiError;
        const message = apiErr?.message ?? "";
        const kind = classifyResumeInterruptFailure({
          code: apiErr?.code,
          message,
          status: apiErr?.status,
        });
        const expiredInterrupt = kind === "expired";
        const alreadyClosed = kind === "already_closed";

        if (
          expiredInterrupt ||
          alreadyClosed ||
          (intent === "cancel" && stateRef.current.generationParameterExpired)
        ) {
          generationResumeSubmissionRef.current = null;
          setGenerationResumeOutcome(null);
          setGenerationResumeLockedIntent(null);
          patchState((prev) => ({
            ...prev,
            generationParameterForm: null,
            generationParameterInterruptId: null,
            generationParameterExpired: false,
            confirmation: null,
            error: null,
            runStatus: "idle",
            activeRunId: null,
          }));
          try {
            await cancelAgentRun(activeRunId, "user_cancel");
          } catch {
            /* best-effort */
          }
          return;
        }

        patchState((prev) => ({
          ...prev,
          error: localizeStreamError(tAgentRef.current, apiErr?.message, "errors.paramsConfirmFailed"),
        }));

        // Unknown result: keep the frozen submission and disallow changing intent/payload.
        setGenerationResumeOutcome("unknown");
        setGenerationResumeLockedIntent(intent);

        // Explicit 4xx (likely "not consumed") can be allowed to edit again.
        if (apiErr?.status >= 400 && apiErr?.status < 500 && apiErr.code !== "IDEMPOTENCY_CONFLICT") {
          generationResumeSubmissionRef.current = null;
          setGenerationResumeOutcome(null);
          setGenerationResumeLockedIntent(null);
        }

        if (apiErr?.code === "IDEMPOTENCY_CONFLICT") {
          // Do not generate new key. Just sync authority for UI correctness.
          void (async () => {
            await syncRunSnapshot(activeRunId);
          })();
        }
      } finally {
        setResuming(false);
      }
    },
    [patchState, reconnect, resuming, syncRunSnapshot],
  );

  const resumeCapabilityParameters = useCallback(
    async (payload: {
      intent: "confirm" | "cancel";
      answers?: Array<{ fieldKey: string; optionId?: string; customText?: string }>;
      skippedFieldKeys?: string[];
      rememberProviderDefaults?: boolean;
    }) => {
      const snapshot = stateRef.current;
      const { activeRunId, capabilityParameterInterruptId, capabilityParameterForm } = snapshot;
      if (!activeRunId || !capabilityParameterInterruptId || !capabilityParameterForm) return;
      if (capabilityResumeInFlightRef.current || resuming) return;

      const intent = payload.intent;
      const signature = JSON.stringify({
        intent,
        answers: payload.answers ?? [],
        skippedFieldKeys: payload.skippedFieldKeys ?? [],
        rememberProviderDefaults: Boolean(payload.rememberProviderDefaults),
      });
      let frozen = capabilityResumeKeyRef.current;
      if (
        !frozen ||
        frozen.interruptId !== capabilityParameterInterruptId ||
        frozen.signature !== signature
      ) {
        frozen = {
          interruptId: capabilityParameterInterruptId,
          signature,
          resumeIdempotencyKey: uuidv4(),
        };
        capabilityResumeKeyRef.current = frozen;
      }

      capabilityResumeInFlightRef.current = true;
      setResuming(true);
      patchState((prev) => ({ ...prev, error: null }));

      submittedCapabilityInterruptIdsRef.current.add(capabilityParameterInterruptId);

      const formSnapshot = {
        capabilityParameterForm: snapshot.capabilityParameterForm,
        capabilityParameterInterruptId,
        capabilityParameterExpired: snapshot.capabilityParameterExpired,
      };

      const clearCapabilityForm = (opts?: { releaseRun?: boolean }) => {
        capabilityResumeKeyRef.current = null;
        patchState((prev) => ({
          ...prev,
          capabilityParameterForm: null,
          capabilityParameterInterruptId: null,
          capabilityParameterExpired: false,
          confirmation: null,
          error: null,
          ...(opts?.releaseRun
            ? { runStatus: "idle" as const, activeRunId: null }
            : {
                runStatus:
                  prev.runStatus === "awaiting_input" ? ("running" as const) : prev.runStatus,
              }),
        }));
      };

      const restoreCapabilityForm = (errorMessage: string) => {
        submittedCapabilityInterruptIdsRef.current.delete(capabilityParameterInterruptId);
        capabilityResumeKeyRef.current = frozen;
        patchState((prev) => ({
          ...prev,
          ...formSnapshot,
          error: errorMessage,
          runStatus: "awaiting_input",
        }));
      };

      const dismissExpiredCapabilityForm = async () => {
        submittedCapabilityInterruptIdsRef.current.delete(capabilityParameterInterruptId);
        clearCapabilityForm({ releaseRun: true });
        try {
          await cancelAgentRun(activeRunId, "user_cancel");
        } catch {
          /* best-effort: local UI already unblocked */
        }
        try {
          closeSse();
        } catch {
          /* ignore */
        }
      };

      // Optimistic: drop sticky card immediately.
      // Confirm continues the run; cancel is terminal and must not look like "思考中".
      if (intent === "cancel") {
        capabilityResumeKeyRef.current = null;
        patchState((prev) => ({
          ...prev,
          capabilityParameterForm: null,
          capabilityParameterInterruptId: null,
          capabilityParameterExpired: false,
          confirmation: null,
          error: null,
          runStatus: "cancelling",
        }));
      } else {
        clearCapabilityForm();
        generationParameterResumeReconnectRef.current = true;
      }

      // Attach SSE without waiting for resume HTTP — creative tokens stream while POST is held open.
      const streamPromise = reconnect(activeRunId).catch(() => undefined);

      try {
        await resumeAgentInterrupt(activeRunId, capabilityParameterInterruptId, {
          resumeIdempotencyKey: frozen.resumeIdempotencyKey,
          response:
            intent === "cancel"
              ? { kind: "capability_parameters", intent: "cancel", answers: [] }
              : {
                  kind: "capability_parameters",
                  intent: "confirm",
                  answers: payload.answers ?? [],
                  skippedFieldKeys: payload.skippedFieldKeys,
                  rememberProviderDefaults: payload.rememberProviderDefaults,
                },
        });
        await syncRunSnapshot(activeRunId);
        if (settleResumeStreamAfterSnapshot(stateRef.current.runStatus) === "abort_stream") {
          closeSse();
          return;
        }
        await streamPromise;
      } catch (err) {
        const apiErr = err as AgentApiError;
        const message = apiErr?.message ?? "";
        const status = typeof apiErr?.status === "number" ? apiErr.status : 0;
        const kind = classifyResumeInterruptFailure({
          code: apiErr?.code,
          message,
          status,
        });
        const alreadyAccepted = kind === "already_consumed";
        const likelyInFlight = kind === "in_flight";

        // Expired / already cancelled: never revive the sticky card.
        if (
          kind === "expired" ||
          kind === "already_closed" ||
          (intent === "cancel" && formSnapshot.capabilityParameterExpired)
        ) {
          await dismissExpiredCapabilityForm();
          return;
        }

        // Timeout / 5xx after server already accepted: sync + keep listening, never revive the card.
        try {
          await syncRunSnapshot(activeRunId);
        } catch {
          /* ignore */
        }

        if (alreadyAccepted || likelyInFlight) {
          // The confirm click marks the interrupt submitted, so the first sync
          // hides the card and looks like 「思考中」. Drop that mark and sync
          // again: a rejected confirm is still awaiting_input.
          if (alreadyAccepted) {
            submittedCapabilityInterruptIdsRef.current.delete(capabilityParameterInterruptId);
            try {
              await syncRunSnapshot(activeRunId);
            } catch {
              /* ignore */
            }
          }
          const stillWaiting =
            alreadyAccepted && stateRef.current.runStatus === "awaiting_input";
          if (stillWaiting) {
            generationParameterResumeReconnectRef.current = false;
            try {
              closeSse();
            } catch {
              /* ignore */
            }
            try {
              await streamPromise;
            } catch {
              /* ignore */
            }
            restoreCapabilityForm(tAgentRef.current("errors.confirmIncomplete"));
            return;
          }
          clearCapabilityForm();
          try {
            if (
              settleResumeStreamAfterSnapshot(stateRef.current.runStatus) === "abort_stream"
            ) {
              closeSse();
              return;
            }
            await streamPromise;
            await reconnect(activeRunId);
          } catch {
            /* ignore */
          }
          return;
        }

        // Explicit recoverable 4xx: restore local form so the user can retry.
        // The optimistic reconnect can land after this and wipe the card back to 「思考中」.
        const retryMessage = message.trim() || tAgentRef.current("errors.confirmRetry");
        submittedCapabilityInterruptIdsRef.current.delete(capabilityParameterInterruptId);
        generationParameterResumeReconnectRef.current = false;
        try {
          closeSse();
        } catch {
          /* ignore */
        }
        try {
          await streamPromise;
        } catch {
          /* ignore */
        }
        restoreCapabilityForm(retryMessage);
      } finally {
        capabilityResumeInFlightRef.current = false;
        setResuming(false);
      }
    },
    [closeSse, patchState, reconnect, resuming, syncRunSnapshot],
  );

  const appendSettlementMessages = useCallback(
    (
      runId: string,
      rows: Array<{
        messageId?: unknown;
        content?: unknown;
        structuredContent?: unknown;
      }>,
    ) => {
      if (!rows.length) return;
      patchState((prev) => {
        let messages = prev.messages;
        for (const row of rows) {
          const content = typeof row.content === "string" ? row.content.trim() : "";
          if (!content) continue;
          const messageId =
            typeof row.messageId === "string" && row.messageId
              ? row.messageId
              : `settlement-${runId}-${content.slice(0, 24)}`;
          messages = insertRunAnchoredMessage(messages, {
            runId,
            content,
            messageId,
            ...(row.structuredContent != null
              ? { structuredContent: row.structuredContent }
              : {}),
          });
        }
        return messages === prev.messages ? prev : { ...prev, messages };
      });
    },
    [patchState],
  );

  return {
    messages: state.messages,
    streamingText: state.streamingText,
    runStatus: state.runStatus,
    activeRunId: state.activeRunId,
    lastSequence: state.lastSequence,
    confirmation: state.confirmation,
    generationParameterForm: state.generationParameterForm,
    generationParameterInterruptId: state.generationParameterInterruptId,
    generationParameterExpired: state.generationParameterExpired,
    generationParameterResumeOutcome: generationResumeOutcome,
    generationParameterResumeLockedIntent: generationResumeLockedIntent,
    capabilityParameterForm: state.capabilityParameterForm,
    capabilityParameterInterruptId: state.capabilityParameterInterruptId,
    capabilityParameterExpired: state.capabilityParameterExpired,
    proposedActions: state.proposedActions,
    liveActionProposeCount: state.liveActionProposeCount,
    plan: state.plan,
    error: state.error,
    resuming,
    sendBlocked: isSendBlocked(state.runStatus, resuming),
    createRunOutcomeUnknown,
    createRunBlockedMessage,
    getPendingCreateRunSubmission,
    clearPendingCreateRunSubmission,
    canStop: canRequestStop(state.runStatus, state.activeRunId),
    sendMessage,
    retryPendingCreateRun,
    stop,
    resume,
    resumeGenerationParameters,
    resumeCapabilityParameters,
    reconnect,
    restoreFromHistory,
    syncRunSnapshot,
    appendSettlementMessages,
    dismissAwaitingActions,
    resetConversationLocal,
    setError: (message: string | null) =>
      patchState((prev) => ({ ...prev, error: message })),
  };
}
