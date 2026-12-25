import type {
  AgentSseEvent,
  AgentPlanSummary,
  CapabilityParameterFormView,
  ConfirmationRequiredPayload,
  GenerationParameterInterruptFormView,
} from "@canvas/lib/api/agent/types";
import { applyMessageDelta } from "@canvas/lib/api/agent/sse";
import {
  applyAuthoritativePlanFields,
  parseDisplayKind,
  parsePlanStatus,
  parseStepStatus,
} from "@canvas/lib/agent/plan-event-parse";
import { parseHistoryResources } from "@canvas/lib/agent/message-attachments";

export type AgentRunUiStatus =
  | "idle"
  | "running"
  | "cancelling"
  | "awaiting_input"
  | "awaiting_action_result"
  | "failed"
  | "cancelled"
  | "completed";

export type ChatUiMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  streaming?: boolean;
  clientMessageId?: string;
  runId?: string;
  /** Persisted or client send time. Streaming placeholders omit this. */
  createdAt?: string;
  /** Persisted structured_content (ask receipt, batch confirm/progress, etc.). */
  structuredContent?: unknown;
  /** Historical safe attachments from structured_content (display only). */
  attachments?: Array<{
    attachmentId: string;
    assetId: string;
    mediaType: "image" | "video" | "audio";
    displayName?: string;
    order: number;
    requestedRole?: string;
    source?: "local_upload" | "asset_library" | "canvas";
    sourceNodeId?: string;
    /** UI-only preview (optimistic send / resolved OSS). Never Create Run authority. */
    previewUrl?: string;
  }>;
  /** Message V2 submittedNodes from structured_content (never live Composer). */
  submittedNodes?: Array<{
    nodeId: string;
    nodeType: "text" | "image" | "video" | "audio" | "unknown";
    name: string;
    contentSummary: string;
    /** UI-only optimistic preview. */
    previewUrl?: string;
  }>;
  /** Message V2 skillSelection display from structured_content. */
  skillSelection?: { skillId: string; name: string } | null;
  /** Assistant artifact/resource rows from structured_content. */
  resources?: Array<{
    kind: "image" | "video" | "audio" | "asset" | "node" | "artifact";
    role: string;
    status: "pending" | "ready" | "failed" | "removed";
    artifactId?: string | null;
    assetId?: string | null;
    generationTaskId?: string | null;
    nodeId?: string | null;
  }>;
};

export type ProposedActionView = {
  actionId: string;
  type: string;
  requiresConfirmation?: boolean;
  canvasId?: string | null;
  idempotencyKey?: string;
  payload?: Record<string, unknown>;
  status?: string;
  retryAvailable?: boolean;
  latestExecutionStatus?: string | null;
  latestExecutionId?: string | null;
  latestAttemptNo?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  expiresAt?: string | null;
};

function proposedActionPayloadScore(payload: Record<string, unknown> | undefined): number {
  if (!payload) return 0;
  const parameters = payload.parameters;
  if (parameters && typeof parameters === "object" && !Array.isArray(parameters)) {
    return 2;
  }
  if (parameters === "[omitted]") return 0;
  return 1;
}

/** Prefer the copy that still carries executable generation parameters. */
export function upsertProposedActionView(
  list: ProposedActionView[],
  incoming: ProposedActionView,
): ProposedActionView[] {
  const idx = list.findIndex((row) => row.actionId === incoming.actionId);
  if (idx < 0) return [...list, incoming];
  const existing = list[idx]!;
  const keepIncoming =
    proposedActionPayloadScore(incoming.payload) >= proposedActionPayloadScore(existing.payload);
  const merged = keepIncoming
    ? { ...existing, ...incoming, payload: incoming.payload ?? existing.payload }
    : { ...incoming, ...existing, payload: existing.payload ?? incoming.payload };
  const next = [...list];
  next[idx] = merged;
  return next;
}

export interface RunStreamState {
  conversationId: string | null;
  activeRunId: string | null;
  runStatus: AgentRunUiStatus;
  lastSequence: number;
  seenSequences: Set<number>;
  seenActionIds: Set<string>;
  messages: ChatUiMessage[];
  streamingText: string;
  confirmation: ConfirmationRequiredPayload | null;
  generationParameterForm: GenerationParameterInterruptFormView | null;
  generationParameterInterruptId: string | null;
  generationParameterExpired: boolean;
  capabilityParameterForm: CapabilityParameterFormView | null;
  capabilityParameterInterruptId: string | null;
  capabilityParameterExpired: boolean;
  proposedActions: ProposedActionView[];
  /** Incremented only on live SSE action.proposed — not on history restore. */
  liveActionProposeCount: number;
  /** Desensitized plan progress (GET Run / plan.* SSE). */
  plan: AgentPlanSummary | null;
  error: string | null;
  closeStream: boolean;
}

export function createEmptyRunStreamState(
  conversationId: string | null = null,
): RunStreamState {
  return {
    conversationId,
    activeRunId: null,
    runStatus: "idle",
    lastSequence: 0,
    seenSequences: new Set(),
    seenActionIds: new Set(),
    messages: [],
    streamingText: "",
    confirmation: null,
    generationParameterForm: null,
    generationParameterInterruptId: null,
    generationParameterExpired: false,
    capabilityParameterForm: null,
    capabilityParameterInterruptId: null,
    capabilityParameterExpired: false,
    proposedActions: [],
    liveActionProposeCount: 0,
    plan: null,
    error: null,
    closeStream: false,
  };
}

/** Prefer top-level event.runId; fall back to payload.runId. */
export function resolveEventRunId(event: AgentSseEvent): string | null {
  if (typeof event.runId === "string" && event.runId) return event.runId;
  const payload = event.payload ?? {};
  if (typeof payload.runId === "string" && payload.runId) return payload.runId;
  return null;
}

/**
 * Close SSE when interrupt/awaiting actions/terminal — NOT on single action.proposed.
 */
export function shouldCloseSseOnEvent(event: AgentSseEvent): boolean {
  const type = String(event.type);
  if (
    type === "run.completed" ||
    type === "run.failed" ||
    type === "run.cancelled" ||
    type === "confirmation.required"
  ) {
    return true;
  }
  if (type === "run.status_changed") {
    const status = String(event.payload?.status ?? "");
    return status === "awaiting_action_result";
  }
  return false;
}

export function isLiveAgentRunStatus(status: AgentRunUiStatus): boolean {
  return (
    status === "running" ||
    status === "cancelling" ||
    status === "awaiting_input" ||
    status === "awaiting_action_result"
  );
}

/**
 * 画布右上角余额：一轮回复落定后刷新一次。
 * 只在本轮从 running / cancelling 进入用户可见的停顿或结束时刷新。
 * 打开历史会话、发送瞬间、轮内连续调用都不刷新。
 * idle 也不刷新：切换或新建会话会把进行中的状态清成 idle，那不是回复结束。
 */
export function shouldRefreshCanvasCreditsAfterAgentTurn(
  previous: AgentRunUiStatus,
  next: AgentRunUiStatus,
): boolean {
  if (previous === next) return false;
  if (previous !== "running" && previous !== "cancelling") return false;
  return (
    next === "awaiting_input" ||
    next === "awaiting_action_result" ||
    next === "completed" ||
    next === "failed" ||
    next === "cancelled"
  );
}

export function isSendBlocked(status: AgentRunUiStatus, resuming: boolean): boolean {
  if (resuming) return true;
  return isLiveAgentRunStatus(status);
}

export const GENERIC_RUN_FAILURE_TEXT = "生成失败";

/** Shown when the user cancels an ask or generation-parameter card. */
export const USER_ASK_CANCEL_REPLY = "已取消，这次先不做了。";

type PageLocale = "zh" | "en";

const FAILURE_COPY: Record<
  PageLocale,
  { generic: string; empty: string; search: string; stuck: string; askCancel: string }
> = {
  zh: {
    generic: GENERIC_RUN_FAILURE_TEXT,
    empty: "这次没有写出回复，请再试一次。",
    search: "当前未开启联网搜索，这次没能查到网上的资料。",
    stuck: "这次操作反复失败，没有完成。请再试一次。",
    askCancel: USER_ASK_CANCEL_REPLY,
  },
  en: {
    generic: "Something failed.",
    empty: "No reply was written. Try again.",
    search: "Web search is off, so this turn could not look anything up.",
    stuck: "This step kept failing and did not finish. Try again.",
    askCancel: "Cancelled. Nothing else will be done this turn.",
  },
};

function pageLocale(locale?: string): PageLocale {
  return locale === "en" ? "en" : "zh";
}

/**
 * Stable id for a Run's failure bubble. The same failure can reach the UI from SSE
 * `run.failed` and from a GET Run snapshot with differently worded text, so identity is
 * pinned to the Run rather than to the message body.
 */
export function runFailureMessageId(runId: string): string {
  return `fail-${runId}`;
}

/** Server-supplied failure text, already user-safe; generic fallback when absent. */
export function runFailureText(
  source: { message?: unknown } | null | undefined,
  locale?: string,
): string {
  const copy = FAILURE_COPY[pageLocale(locale)];
  const message = source?.message;
  if (typeof message !== "string") return copy.generic;
  const text = message.trim();
  if (!text) return copy.generic;
  if (text.startsWith("LOOP_EMPTY_RESPONSE")) return copy.empty;
  if (/SEARCH_DISABLED|当前未开启联网搜索/.test(text)) return copy.search;
  if (text.startsWith("LOOP_TOOL_STUCK")) return copy.stuck;
  return text;
}

/**
 * Place an assistant message next to its own Run's messages.
 *
 * Generation is asynchronous, so a Run's output can surface long after the user moved on
 * to another turn. Appending would read as a reply to whatever was asked last, so the
 * message is anchored to the Run it belongs to: after that Run's last message, or after
 * its user bubble when it never produced one. Only a Run with no message at all falls
 * back to appending.
 *
 * Idempotent by messageId. Other Runs' messages — including streaming placeholders —
 * are never touched.
 */
export function insertRunAnchoredMessage(
  messages: ReadonlyArray<ChatUiMessage>,
  message: {
    runId?: string | null;
    content: string;
    messageId: string;
    resources?: ChatUiMessage["resources"];
    structuredContent?: unknown;
    createdAt?: string;
  },
): ChatUiMessage[] {
  const existingIdx = messages.findIndex((m) => m.id === message.messageId);
  if (existingIdx >= 0) {
    return messages.map((m, i) =>
      i === existingIdx ? mergeCompletedAssistantMessage(m, message) : m,
    );
  }

  const runId = message.runId ?? undefined;
  const inserted: ChatUiMessage = {
    id: message.messageId,
    role: "assistant",
    content: message.content,
    ...(runId ? { runId } : {}),
    ...(message.resources && message.resources.length > 0
      ? { resources: message.resources }
      : {}),
    ...(message.structuredContent != null
      ? { structuredContent: message.structuredContent }
      : {}),
    createdAt: message.createdAt ?? new Date().toISOString(),
  };

  const anchor = runId ? messages.map((m) => m.runId).lastIndexOf(runId) : -1;
  if (anchor < 0) return [...messages, inserted];
  return [...messages.slice(0, anchor + 1), inserted, ...messages.slice(anchor + 1)];
}

function mergeCompletedAssistantMessage(
  prev: ChatUiMessage,
  patch: {
    content: string;
    resources?: ChatUiMessage["resources"];
    structuredContent?: unknown;
    createdAt?: string;
  },
): ChatUiMessage {
  return {
    ...prev,
    createdAt: prev.createdAt ?? patch.createdAt,
    content: prev.content || patch.content,
    ...(patch.resources && patch.resources.length > 0 ? { resources: patch.resources } : {}),
    ...(patch.structuredContent != null && prev.structuredContent == null
      ? { structuredContent: patch.structuredContent }
      : {}),
  };
}

function messageTimestampFromPayload(payload: Record<string, unknown> | undefined): string {
  const raw = payload?.createdAt ?? payload?.created_at;
  if (typeof raw === "string" && raw.trim() && !Number.isNaN(Date.parse(raw))) return raw.trim();
  return new Date().toISOString();
}

function structuredContentFromPayload(payload: Record<string, unknown>): unknown {
  if (payload.structuredContent != null) return payload.structuredContent;
  if (payload.structured_content != null) return payload.structured_content;
  return undefined;
}

function resourcesFromCompletedPayload(
  payload: Record<string, unknown>,
): ChatUiMessage["resources"] | undefined {
  const resources = parseHistoryResources(structuredContentFromPayload(payload));
  return resources.length > 0 ? resources : undefined;
}

/**
 * Anchored insert for a Run's terminal failure. Additionally deduped by (runId, content),
 * because the same failure reaches us from SSE `run.failed` and from a GET Run snapshot,
 * which may word it differently and, in older sessions, under a different id.
 */
export function userCancelReplyText(
  source: { message?: unknown } | null | undefined,
  locale?: string,
): string {
  const fallback = FAILURE_COPY[pageLocale(locale)].askCancel;
  const message = source?.message;
  if (typeof message !== "string") return fallback;
  const text = message.trim();
  return text || fallback;
}

export function userCancelMessageId(runId: string): string {
  return `cancel-${runId}`;
}

/** Anchored assistant bubble for a user cancel. Skips a second copy of the same sentence. */
export function insertUserCancelReply(
  messages: ReadonlyArray<ChatUiMessage>,
  reply: { runId?: string | null; content: string; messageId: string },
): ChatUiMessage[] {
  const runId = reply.runId ?? undefined;
  const already = messages.some(
    (m) =>
      m.role === "assistant" &&
      m.content === reply.content &&
      (runId ? m.runId === runId : !m.runId),
  );
  if (already) return [...messages];
  return insertRunAnchoredMessage(messages, reply);
}

export function insertRunFailureMessage(
  messages: ReadonlyArray<ChatUiMessage>,
  failure: { runId?: string | null; content: string; messageId: string },
): ChatUiMessage[] {
  const runId = failure.runId ?? undefined;
  const sameFailureShown = messages.some(
    (m) =>
      m.role === "assistant" &&
      m.content === failure.content &&
      (runId ? m.runId === runId : !m.runId),
  );
  if (sameFailureShown) return [...messages];
  return insertRunAnchoredMessage(messages, failure);
}

/**
 * Whether a Run's events arrive after the user already started another turn.
 *
 * `activeRunId` is reset to null while a new Create Run is in flight, and the previous
 * Run's stream is only aborted once that POST resolves. In that window `activeRunId`
 * cannot identify a stale Run, but the timeline can: if a user message sits after this
 * Run's last message, the Run has been superseded.
 *
 * Unknown Runs (no message of their own) are not treated as superseded, so a Run that is
 * merely starting up is never downgraded to timeline-only.
 */
export function isSupersededRunEvent(
  messages: ReadonlyArray<ChatUiMessage>,
  runId: string,
): boolean {
  const anchor = messages.map((m) => m.runId).lastIndexOf(runId);
  if (anchor < 0) return false;
  return messages.slice(anchor + 1).some((m) => m.role === "user");
}

/** How far a fetched Run snapshot may reach into the UI. */
export type RunSnapshotScope = "current" | "timeline_only" | "ignored";

/**
 * Decide the authority of a fetched Run snapshot.
 *
 * Must be evaluated against the state that exists once the request has resolved: a Run
 * that was current when the GET started can be superseded before it returns, and applying
 * it as `current` would then hand an old Run's terminal state to the Run in view.
 *
 * `activeRunId` alone is not enough. Between a new Create Run being submitted and its
 * run.created arriving, activeRunId is null while the new turn's user message is already
 * on screen — so the timeline is consulted for the same "superseded" fact the SSE reducer
 * uses, and both paths agree on which Run the user is actually watching.
 */
export function resolveRunSnapshotScope(input: {
  activeRunId: string | null;
  snapshotRunId: string;
  belongsToConversation: boolean;
  messages: ReadonlyArray<ChatUiMessage>;
}): RunSnapshotScope {
  if (!input.belongsToConversation) return "ignored";
  if (input.activeRunId) {
    return input.activeRunId === input.snapshotRunId ? "current" : "timeline_only";
  }
  return isSupersededRunEvent(input.messages, input.snapshotRunId)
    ? "timeline_only"
    : "current";
}

/**
 * Fold an event from a Run the user has already moved past.
 *
 * Only user-visible output survives, and always anchored to its own Run. Everything that
 * describes progress — status, plan, interrupts, actions, streaming text — belongs to the
 * Run in view and must not be touched, nor may this event consume the current Run's
 * sequence bookkeeping or close its stream.
 */
function reduceSupersededRunEvent(
  next: RunStreamState,
  event: AgentSseEvent,
  eventRunId: string,
  opts?: { newMessageId?: () => string; locale?: string },
): RunStreamState {
  const type = String(event.type);
  const payload = event.payload ?? {};

  if (type === "run.failed") {
    next.messages = insertRunFailureMessage(next.messages, {
      runId: eventRunId,
      content: runFailureText(payload, opts?.locale),
      messageId: runFailureMessageId(eventRunId),
    });
    return next;
  }

  if (type === "message.completed") {
    const content = typeof payload.content === "string" ? payload.content : "";
    // No streamingText to fall back on: this Run's deltas were dropped. An empty
    // completion has nothing to show, so skip it rather than render a blank bubble.
    // Ask-receipt cards may ship with structuredContent even when content is sparse —
    // still require non-empty content (writer always sets a fallback string).
    if (!content) return next;
    const structuredContent = structuredContentFromPayload(payload);
    next.messages = insertRunAnchoredMessage(next.messages, {
      runId: eventRunId,
      content,
      messageId:
        typeof payload.messageId === "string"
          ? payload.messageId
          : (opts?.newMessageId?.() ?? `msg-${eventRunId}-${event.sequence}`),
      resources: resourcesFromCompletedPayload(payload),
      ...(structuredContent != null ? { structuredContent } : {}),
      createdAt: messageTimestampFromPayload(payload),
    });
    return next;
  }

  return next;
}

/**
 * Apply one SSE event. Events belonging to a Run other than the one in view are reduced
 * as timeline-only (see `reduceSupersededRunEvent`); everything else drives the full UI.
 */
export function reduceRunStreamEvent(
  state: RunStreamState,
  event: AgentSseEvent,
  opts?: { newMessageId?: () => string; locale?: string },
): RunStreamState {
  const next: RunStreamState = {
    ...state,
    seenSequences: new Set(state.seenSequences),
    seenActionIds: new Set(state.seenActionIds),
    messages: [...state.messages],
    proposedActions: [...state.proposedActions],
    closeStream: false,
  };

  const eventRunId = resolveEventRunId(event);
  // Two ways an event can belong to a Run other than the one in view: activeRunId names a
  // different Run, or activeRunId is momentarily null (new Create Run in flight) while the
  // timeline already shows the user moved past this Run.
  const belongsToSupersededRun = Boolean(
    eventRunId &&
      (next.activeRunId
        ? eventRunId !== next.activeRunId
        : isSupersededRunEvent(next.messages, eventRunId)),
  );
  // Must be decided before sequence bookkeeping: a superseded Run's sequence numbers are
  // not comparable with the current Run's and must never be recorded against it.
  if (belongsToSupersededRun) {
    return reduceSupersededRunEvent(next, event, eventRunId!, opts);
  }

  if (next.seenSequences.has(event.sequence)) {
    return next;
  }
  next.seenSequences.add(event.sequence);
  if (event.sequence > next.lastSequence) {
    next.lastSequence = event.sequence;
  }

  const type = String(event.type);
  const payload = event.payload ?? {};

  if (type === "run.created") {
    if (eventRunId) next.activeRunId = eventRunId;
    // Stamp the optimistic user bubble, which was appended before the run id existed.
    // It then anchors this run's position in the timeline for late-arriving events.
    const lastIndex = next.messages.length - 1;
    const last = next.messages[lastIndex];
    if (eventRunId && last && last.role === "user" && !last.runId) {
      next.messages = [
        ...next.messages.slice(0, lastIndex),
        { ...last, runId: eventRunId },
      ];
    }
    if (next.runStatus !== "cancelling") next.runStatus = "running";
  }

  if (type === "run.status_changed") {
    if (eventRunId && !next.activeRunId) next.activeRunId = eventRunId;
    const status = String(payload.status ?? "");
    if (status === "cancel_requested") {
      next.runStatus = "cancelling";
    } else if (status === "running" || status === "pending") {
      if (next.runStatus !== "cancelling") next.runStatus = "running";
    }
    if (status === "awaiting_input") next.runStatus = "awaiting_input";
    if (status === "awaiting_action_result") next.runStatus = "awaiting_action_result";
  }

  if (type === "message.delta") {
    if (eventRunId && !next.activeRunId) next.activeRunId = eventRunId;
    next.streamingText = applyMessageDelta(next.streamingText, payload);
    if (next.runStatus !== "cancelling") next.runStatus = "running";
  }

  if (type === "message.snapshot") {
    next.streamingText =
      typeof payload.content === "string" ? payload.content : next.streamingText;
  }

  if (type === "message.completed") {
    const content =
      typeof payload.content === "string" ? payload.content : next.streamingText;
    const messageId =
      typeof payload.messageId === "string"
        ? payload.messageId
        : (opts?.newMessageId?.() ?? `msg-${event.sequence}`);
    const resources = resourcesFromCompletedPayload(payload);
    const structuredContent = structuredContentFromPayload(payload);
    const runId = next.activeRunId ?? eventRunId ?? undefined;
    // Always drop streaming placeholders; then idempotently upsert by messageId.
    const withoutStreaming = next.messages.filter((m) => !m.streaming);
    const existingIdx = withoutStreaming.findIndex((m) => m.id === messageId);
    next.messages =
      existingIdx >= 0
        ? withoutStreaming.map((m, i) =>
            i === existingIdx
              ? mergeCompletedAssistantMessage(m, {
                  content,
                  resources,
                  structuredContent,
                  createdAt: messageTimestampFromPayload(payload),
                })
              : m,
          )
        : [
            ...withoutStreaming,
            {
              id: messageId,
              role: "assistant",
              content,
              createdAt: messageTimestampFromPayload(payload),
              ...(runId ? { runId } : {}),
              ...(resources && resources.length > 0 ? { resources } : {}),
              ...(structuredContent != null ? { structuredContent } : {}),
            },
          ];
    next.streamingText = "";
  }

  if (type === "plan.created") {
    if (eventRunId && !next.activeRunId) next.activeRunId = eventRunId;
    const planStatus = parsePlanStatus(payload.planStatus ?? payload.status);
    if (!planStatus) {
      // Fail-closed: ignore malformed plan.created
      return next;
    }
    const totalSteps =
      typeof payload.totalSteps === "number" ? payload.totalSteps : Number(payload.totalSteps ?? 0);
    next.plan = {
      status: planStatus,
      currentStepKey: null,
      totalSteps: Number.isFinite(totalSteps) ? totalSteps : 0,
      steps: next.plan?.steps ?? [],
    };
    next.plan = applyAuthoritativePlanFields(next.plan, {
      ...payload,
      currentStepKey: payload.currentStepKey ?? null,
    }) ?? next.plan;
    if (next.runStatus !== "cancelling" && planStatus === "running") {
      next.runStatus = "running";
    }
  }

  if (type === "plan.step.updated") {
    if (eventRunId && !next.activeRunId) next.activeRunId = eventRunId;
    const key = typeof payload.key === "string" ? payload.key : "";
    const status = parseStepStatus(payload.status);
    const displayKind = parseDisplayKind(payload.displayKind);
    const planStatus = parsePlanStatus(payload.planStatus);
    if (!status || !displayKind || !planStatus || !key) {
      // Fail-closed: ignore malformed plan.step.updated
      return next;
    }
    const sequence =
      typeof payload.sequence === "number" ? payload.sequence : Number(payload.sequence ?? 0);
    const totalSteps =
      typeof payload.totalSteps === "number"
        ? payload.totalSteps
        : Number(payload.totalSteps ?? next.plan?.totalSteps ?? 0);
    const steps = [...(next.plan?.steps ?? [])];
    const row = {
      key,
      status,
      displayKind,
      sequence: Number.isFinite(sequence) ? sequence : 0,
    };
    const idx = steps.findIndex((s) => s.key === key);
    if (idx >= 0) steps[idx] = row;
    else steps.push(row);
    steps.sort((a, b) => a.sequence - b.sequence);

    let plan: AgentPlanSummary = {
      status: planStatus,
      currentStepKey: next.plan?.currentStepKey ?? null,
      totalSteps: Number.isFinite(totalSteps) ? totalSteps : steps.length,
      steps,
    };
    plan = applyAuthoritativePlanFields(plan, payload) ?? plan;
    next.plan = plan;

    if (
      next.runStatus !== "cancelling" &&
      next.runStatus !== "awaiting_input" &&
      next.runStatus !== "awaiting_action_result"
    ) {
      if (planStatus === "running") next.runStatus = "running";
      if (planStatus === "awaiting_input") next.runStatus = "awaiting_input";
      if (planStatus === "awaiting_action_result") next.runStatus = "awaiting_action_result";
    }
  }

  if (type === "confirmation.required") {
    if (eventRunId && !next.activeRunId) next.activeRunId = eventRunId;
    const interruptType = typeof (payload as { interruptType?: unknown }).interruptType === "string"
      ? String((payload as { interruptType?: unknown }).interruptType)
      : null;
    if (
      interruptType === "generation_parameters" &&
      (payload as { form?: unknown }).form &&
      typeof (payload as { form?: unknown }).form === "object"
    ) {
      // Legacy GenerationParameterCard UI removed — ignore form payloads.
      // Loop publishes capability_parameters tabs instead.
      next.generationParameterForm = null;
      next.generationParameterInterruptId = null;
      next.generationParameterExpired = false;
      next.confirmation = null;
    } else if (
      interruptType === "capability_parameters" &&
      (payload as { capabilityParameterForm?: unknown }).capabilityParameterForm &&
      typeof (payload as { capabilityParameterForm?: unknown }).capabilityParameterForm === "object"
    ) {
      const form = (payload as { capabilityParameterForm: CapabilityParameterFormView })
        .capabilityParameterForm;
      const interruptId = String((payload as { interruptId?: unknown }).interruptId ?? "");
      if (interruptId && next.capabilityParameterInterruptId === interruptId) {
        next.runStatus = "awaiting_input";
        next.closeStream = true;
        return next;
      }
      next.capabilityParameterForm = form;
      next.capabilityParameterInterruptId = interruptId;
      const expiresAt = (payload as { expiresAt?: unknown }).expiresAt;
      const expired =
        typeof expiresAt === "string" ? new Date(expiresAt).getTime() < Date.now() : false;
      next.capabilityParameterExpired = expired;
      next.generationParameterForm = null;
      next.generationParameterInterruptId = null;
      next.generationParameterExpired = false;
      next.confirmation = null;
    } else {
      next.confirmation = payload as ConfirmationRequiredPayload;
      next.generationParameterForm = null;
      next.generationParameterInterruptId = null;
      next.generationParameterExpired = false;
      next.capabilityParameterForm = null;
      next.capabilityParameterInterruptId = null;
      next.capabilityParameterExpired = false;
      // Ensure batch confirm appears in the timeline bubble (message.completed may race).
      const batch =
        payload && typeof payload === "object"
          ? (payload as { generationBatch?: unknown }).generationBatch
          : null;
      if (
        batch &&
        typeof batch === "object" &&
        (batch as { schemaVersion?: unknown }).schemaVersion ===
          "generation_batch_confirm_1" &&
        typeof (batch as { batchId?: unknown }).batchId === "string"
      ) {
        const batchId = String((batch as { batchId: string }).batchId);
        const messageId = `batch-confirm:${batchId}`;
        const already = next.messages.some(
          (m) =>
            m.id === messageId ||
            (m.structuredContent &&
              typeof m.structuredContent === "object" &&
              (m.structuredContent as { batchId?: unknown }).batchId === batchId),
        );
        if (!already) {
          next.messages = [
            ...next.messages,
            {
              id: messageId,
              role: "assistant",
              content:
                typeof (payload as { question?: unknown }).question === "string"
                  ? String((payload as { question: string }).question)
                  : "确认生成任务？",
              runId: next.activeRunId ?? eventRunId ?? undefined,
              structuredContent: batch,
              createdAt: messageTimestampFromPayload(payload),
            },
          ];
        }
      }
    }
    next.runStatus = "awaiting_input";
  }

  if (type === "action.proposed") {
    const actionId =
      typeof payload.actionId === "string"
        ? payload.actionId
        : typeof (payload as { id?: string }).id === "string"
          ? String((payload as { id: string }).id)
          : "";
    if (actionId) {
      const incoming: ProposedActionView = {
        actionId,
        type: String(payload.type ?? "action"),
        requiresConfirmation: Boolean(payload.requiresConfirmation),
        canvasId:
          typeof payload.canvasId === "string" ? payload.canvasId : null,
        idempotencyKey:
          typeof payload.idempotencyKey === "string"
            ? payload.idempotencyKey
            : undefined,
        payload: (payload.payload as Record<string, unknown> | undefined) ?? {},
      };
      const hadAction = next.seenActionIds.has(actionId);
      next.seenActionIds.add(actionId);
      next.proposedActions = upsertProposedActionView(next.proposedActions, incoming);
      if (!hadAction) {
        next.liveActionProposeCount += 1;
      }
    }
    // Do not close; wait for status awaiting_action_result or terminal.
  }

  if (type === "run.completed") {
    next.runStatus = "completed";
    next.error = null;
    next.confirmation = null;
    next.generationParameterForm = null;
    next.generationParameterInterruptId = null;
    next.generationParameterExpired = false;
    next.capabilityParameterForm = null;
    next.capabilityParameterInterruptId = null;
    next.capabilityParameterExpired = false;
    next.proposedActions = [];
  }
  if (type === "run.failed") {
    next.runStatus = "failed";
    // The failing Run identifies itself; `activeRunId` is only a fallback for events
    // that carry no run id. Preferring activeRunId would mislabel a late failure.
    const failRunId = eventRunId ?? next.activeRunId ?? undefined;
    // This Run is terminal, so its own streaming placeholder goes; other Runs' stay.
    next.messages = next.messages.filter(
      (m) => !(m.streaming && (!m.runId || m.runId === failRunId)),
    );
    next.messages = insertRunFailureMessage(next.messages, {
      runId: failRunId,
      content: runFailureText(payload, opts?.locale),
      messageId: failRunId
        ? runFailureMessageId(failRunId)
        : (opts?.newMessageId?.() ?? `fail-${event.sequence}`),
    });
    // Prefer timeline bubble over sticky footer banner.
    next.error = null;
    next.streamingText = "";
    next.confirmation = null;
    next.generationParameterForm = null;
    next.generationParameterInterruptId = null;
    next.generationParameterExpired = false;
    next.capabilityParameterForm = null;
    next.capabilityParameterInterruptId = null;
    next.capabilityParameterExpired = false;
    next.proposedActions = [];
  }
  if (type === "run.cancelled") {
    next.runStatus = "cancelled";
    // This Run is terminal, so its own streaming placeholder goes; other Runs' stay.
    const cancelRunId = eventRunId ?? next.activeRunId ?? undefined;
    next.messages = next.messages.filter(
      (m) => !(m.streaming && (!m.runId || m.runId === cancelRunId)),
    );
    if (payload.reason === "user_cancelled_ask" || typeof payload.message === "string") {
      next.messages = insertUserCancelReply(next.messages, {
        runId: cancelRunId,
        content: userCancelReplyText(payload, opts?.locale),
        messageId: cancelRunId
          ? userCancelMessageId(cancelRunId)
          : (opts?.newMessageId?.() ?? `cancel-${event.sequence}`),
      });
    }
    next.streamingText = "";
    next.confirmation = null;
    next.generationParameterForm = null;
    next.generationParameterInterruptId = null;
    next.generationParameterExpired = false;
    next.capabilityParameterForm = null;
    next.capabilityParameterInterruptId = null;
    next.capabilityParameterExpired = false;
    next.proposedActions = [];
  }

  // Avoid lingering parameter card when the run moves forward.
  if (type === "run.status_changed") {
    const status = String(payload.status ?? "");
    if (status === "awaiting_action_result") {
      next.confirmation = null;
      next.generationParameterForm = null;
      next.generationParameterInterruptId = null;
      next.generationParameterExpired = false;
      next.capabilityParameterForm = null;
      next.capabilityParameterInterruptId = null;
      next.capabilityParameterExpired = false;
    }
  }

  next.closeStream = shouldCloseSseOnEvent(event);
  return next;
}

export function latestRunIdFromMessages(
  messages: Array<{ runId?: string | null }>,
): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const id = messages[i]?.runId;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

/** PostgreSQL run restore must stay scoped to the open conversation. */
export function runBelongsToConversation(
  run: { conversationId?: string | null },
  conversationId: string | null,
): boolean {
  if (!conversationId) return false;
  if (!run.conversationId) return false;
  return String(run.conversationId) === conversationId;
}
