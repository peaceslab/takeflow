"use client";

import { createStore, useStore } from "zustand";
import { useTransition, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import type { Edge, Node, Viewport } from "@xyflow/react";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import {
  ArrowDown,
  History,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@canvas/components/ui/button";
import { AgentScrollArea } from "./AgentScrollArea";
import { cn, formatCredits } from "@canvas/lib/utils";
import { AgentApiError, getAgentUserSettings, type AgentUserSettings } from "@canvas/lib/api/agent";
import { getAgentProjectBudget } from "@canvas/lib/api/flow";
import { agentQueryKeys } from "@canvas/hooks/agent/query-keys";
import { useAgentBootstrap } from "@canvas/hooks/agent/useAgentBootstrap";
import {
  useAgentConversations,
  useCreateAgentConversation,
  useDeleteAgentConversation,
  useUpdateAgentConversation,
} from "@canvas/hooks/agent/useAgentConversations";
import { useAgentMessages } from "@canvas/hooks/agent/useAgentMessages";
import { useAgentOfficialSkills, useAgentUserSkills, useInvalidateAgentSkills } from "@canvas/hooks/agent/useAgentSkills";
import { useAgentRunStream } from "@canvas/hooks/agent/useAgentRunStream";
import {
  useAgentActionExecutor,
  useAgentCanvasHost,
} from "@canvas/hooks/agent/useAgentActionExecutor";
import { useAgentNodePlacement } from "@canvas/hooks/agent/useAgentNodePlacement";
import type { FormalAction } from "@canvas/lib/agent/action-executor";
import {
  actionForRetry,
  actionsForContinue,
  commitPendingAfterBatch,
  isPendingActionRetryable,
  mergePendingFromServerSnapshot,
  pendingActionStatusLabelKey,
  pruneStalePendingActions,
} from "@canvas/lib/agent/action-executor";
import {
  AGENT_PANEL_MAX_WIDTH,
  AGENT_PANEL_MIN_WIDTH,
  clampAgentPanelWidth,
  persistAgentPanelWidth,
  useAgentPanel,
} from "./AgentPanelContext";
import { AgentComposer } from "./AgentComposer";
import { AgentEmptyWelcome } from "./AgentEmptyWelcome";
import { AgentMessageOutlineRail } from "./AgentMessageOutlineRail";
import { AgentConfirmationCard } from "./AgentConfirmationCard";
import {
  GenerationBatchConfirmCard,
  parseGenerationBatchConfirmStructuredContent,
} from "./GenerationBatchConfirmCard";
import { GenerationBatchProgressCard } from "./GenerationBatchProgressCard";
import {
  GENERATION_BATCH_OPTION_IDS,
  extractGenerationBatchConfirm,
  extractGenerationBatchProgress,
  resolveConfirmationOptionId,
} from "./generationBatchUi";
import { CapabilityParameterCard } from "./CapabilityParameterCard";
import { AgentArtifactCard } from "./AgentArtifactCard";
import {
  AgentMessageBubble,
  AgentStreamingBubble,
} from "./AgentMessageBubble";
import { useAgentArtifacts } from "@canvas/hooks/agent/useAgentArtifacts";
import { useAgentComposerDraft } from "@canvas/hooks/agent/useAgentComposerDraft";
import { useAgentUserSettings } from "@canvas/hooks/agent/useAgentUserSettings";
import {
  buildAgentChatTimeline,
  deferGenerationResultClock,
  generationResultClockIso,
} from "@canvas/lib/agent/chat-timeline";
import { shouldShowPendingActionControls } from "@canvas/lib/agent/pending-action-panel";
import { nextActiveConversationId } from "@canvas/lib/agent/active-conversation";
import {
  conversationActivityIso,
  formatConversationActivityAbsolute,
  formatConversationActivityTime,
  type ActivityTimeLabels,
} from "@canvas/lib/agent/conversation-activity-time";
import {
  formatMessageDayLabel,
  type MessageDayLabels,
  messageDayKey,
  persistedMessageIso,
} from "@canvas/lib/agent/message-time";
import {
  DEFAULT_AGENT_CONVERSATION_TITLE,
  deriveAgentConversationTitle,
  shouldAutoTitleConversation,
} from "@canvas/lib/agent/conversation-title";
import { acknowledgeAgentBudget } from "@canvas/lib/agent/acknowledge-agent-budget";
import {
  agentNotificationBody,
  agentNotificationOptions,
  executionModeForNewConversation,
  shouldSendAgentNotification,
} from "@canvas/lib/agent/agent-settings";
import {
  isLiveAgentRunStatus,
  shouldRefreshCanvasCreditsAfterAgentTurn,
} from "@canvas/lib/agent/run-stream-state";
import {
  distanceFromBottom,
  isOwnPinScroll,
  shouldReleaseStick,
  stickPinTarget,
} from "@canvas/lib/agent/stick-to-bottom";
import {
  resolveAgentWaitIndicator,
  resolveAgentWaitLabelKey,
} from "@canvas/lib/agent/wait-indicator";
import { uploadLocalFileAsAsset } from "./AgentAttachmentMenu";
import {
  AgentWaitIndicator,
} from "./AgentWaitIndicator";
import type { ComposerSubmissionBatch } from "@canvas/lib/agent/composer-draft";
import {
  persistComposerBatchCleanup,
  readComposerBatchCleanup,
  removeComposerBatchCleanup,
} from "@canvas/lib/agent/composer-batch-registry";
import {
  composerEffectsForSendResolution,
  type CreateRunSendAttemptTracker,
} from "@canvas/lib/agent/create-run-send-outcome";

const PENDING_ACTIONS_KEY = "takeflow:agent-pending-actions:v1";
const ACTIVE_CONVERSATION_KEY = "takeflow:agent-active-conversation:v1";

function activeConversationStorageKey(canvasId: string) {
  return `${ACTIVE_CONVERSATION_KEY}:${canvasId}`;
}

function loadPersistedConversationId(canvasId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(activeConversationStorageKey(canvasId));
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

function persistActiveConversationId(canvasId: string, conversationId: string | null) {
  if (typeof window === "undefined") return;
  try {
    const key = activeConversationStorageKey(canvasId);
    if (!conversationId) localStorage.removeItem(key);
    else localStorage.setItem(key, conversationId);
  } catch {
    /* ignore */
  }
}

function loadPendingActions(conversationId: string | null): FormalAction[] {
  if (!conversationId || typeof window === "undefined") return [];
  try {
    const all = JSON.parse(localStorage.getItem(PENDING_ACTIONS_KEY) ?? "{}") as Record<
      string,
      FormalAction[]
    >;
    return Array.isArray(all[conversationId])
      ? pruneStalePendingActions(all[conversationId])
      : [];
  } catch {
    return [];
  }
}

function savePendingActions(conversationId: string | null, actions: FormalAction[]) {
  if (!conversationId || typeof window === "undefined") return;
  try {
    const all = JSON.parse(localStorage.getItem(PENDING_ACTIONS_KEY) ?? "{}") as Record<
      string,
      FormalAction[]
    >;
    const pruned = pruneStalePendingActions(actions);
    if (!pruned.length) delete all[conversationId];
    else all[conversationId] = pruned;
    localStorage.setItem(PENDING_ACTIONS_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

export function AgentChatPanel({
  canvasId,
  canvasName,
  getNodes,
  setNodes,
  getViewport,
  fitView,
  canvasSelectionHandlerRef,
  canvasNodesDeletedHandlerRef,
  dispatchCommand,
  flushCommands,
  getEdges,
  setEdges,
  dropPendingForCreatedNodes,
}: {
  canvasId: string;
  canvasName: string;
  getNodes: () => Node[];
  setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  dispatchCommand?: (action: CanvasAction) => void;
  flushCommands?: () => Promise<void>;
  getEdges?: () => Edge[];
  setEdges?: (updater: (edges: Edge[]) => Edge[]) => void;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  getViewport?: () => Viewport;
  fitView?: (options?: {
    nodes?: Array<{ id: string }>;
    padding?: number;
    duration?: number;
    maxZoom?: number;
  }) => void;
  canvasSelectionHandlerRef?: React.MutableRefObject<
    ((nodes: Node[]) => void) | null
  >;
  canvasNodesDeletedHandlerRef?: React.MutableRefObject<
    ((nodes: Node[]) => void) | null
  >;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const locale = useLocale();
  const dayLabels = useMemo<MessageDayLabels>(
    () => ({
      today: tAgent("time.today"),
      yesterday: tAgent("time.yesterday"),
      sameYear: (month, day) => tAgent("time.sameYear", { month, day }),
      otherYear: (year, month, day) => tAgent("time.otherYear", { year, month, day }),
    }),
    [tAgent],
  );
  const activityLabels = useMemo<ActivityTimeLabels>(
    () => ({
      justNow: tAgent("time.justNow"),
      minutesAgo: (count) => tAgent("time.minutesAgo", { count }),
      hoursAgo: (count) => tAgent("time.hoursAgo", { count }),
      yesterday: tAgent("time.yesterday"),
      daysAgo: (count) => tAgent("time.daysAgo", { count }),
      sameYear: (month, day) => tAgent("time.sameYear", { month, day }),
      otherYear: (year, month, day) => tAgent("time.otherYear", { year, month, day }),
    }),
    [tAgent],
  );
  const displayConversationTitle = (title: string | null | undefined) => {
    if (title === DEFAULT_AGENT_CONVERSATION_TITLE) return tAgent("conversation.new");
    return title || t("agentChat.untitled");
  };
  const {
    open,
    setOpen,
    setSettingsOpen,
    activeConversationId,
    setActiveConversationId,
    canCreateRun,
    panelWidth: width,
    setPanelWidth: setWidth,
  } = useAgentPanel();
  const [draft, setDraft] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [renamingConversationId, setRenamingConversationId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renamingConversationIdRef = useRef<string | null>(null);
  const [historyNow, setHistoryNow] = useState(() => Date.now());
  // Keep late batch results scoped to their original conversation.
  const pendingStore = useMemo(() => createStore<FormalAction[]>(() => loadPendingActions(activeConversationId)), [activeConversationId]);
  const pendingActions = useStore(pendingStore);
  const setPendingActions = pendingStore.setState;
  const [manualBusy, setActionBusy] = useState(false);
  const [batchBusy, startBatch] = useTransition();
  const actionBusy = manualBusy || batchBusy;
  const [awaitingStale, setAwaitingStale] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const draggingRef = useRef(false);
  const listEndRef = useRef<HTMLDivElement>(null);
  const messageViewportRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const scrollStickRafRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const lastScrollHeightRef = useRef(0);
  const suppressStickPinRef = useRef(false);
  const showJumpToBottomRef = useRef(false);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const setJumpVisible = useCallback((visible: boolean) => {
    if (showJumpToBottomRef.current === visible) return;
    showJumpToBottomRef.current = visible;
    setShowJumpToBottom(visible);
  }, []);
  const programmaticTargetRef = useRef<number | null>(null);
  const assignProgrammaticScrollTop = useCallback((viewport: HTMLElement) => {
    const target = stickPinTarget({
      scrollTop: viewport.scrollTop,
      scrollHeight: viewport.scrollHeight,
      clientHeight: viewport.clientHeight,
    });
    // Already parked. A redundant write still fires scroll, and the clamp
    // that follows can look like the user scrolled up.
    if (target == null) return;
    programmaticTargetRef.current = target;
    programmaticScrollRef.current = true;
    viewport.scrollTop = target;
  }, []);
  const autoExecOnceRef = useRef<string | null>(null);
  /** After 图一 batch confirm, skip 图二 and auto-run proposed generation actions. */
  const [generationBatchAlreadyConfirmed, setGenerationBatchAlreadyConfirmed] =
    useState(false);

  useEffect(() => {
    if (!showHistory) return;
    const timer = window.setInterval(() => setHistoryNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [showHistory]);

  const bootstrap = useAgentBootstrap(open);
  const userSettings = useAgentUserSettings();
  const executionMode = executionModeForNewConversation(userSettings.data);
  const conversations = useAgentConversations(open);
  const createConversation = useCreateAgentConversation();
  const updateConversation = useUpdateAgentConversation();
  const deleteConversation = useDeleteAgentConversation();
  const officialSkills = useAgentOfficialSkills(open);
  const userSkills = useAgentUserSkills(open);
  const invalidateSkills = useInvalidateAgentSkills();
  const history = useAgentMessages(activeConversationId, open && Boolean(activeConversationId));
  const stream = useAgentRunStream(activeConversationId);
  const queryClient = useQueryClient();
  const creditsRefreshStatusRef = useRef(stream.runStatus);
  useEffect(() => {
    const previous = creditsRefreshStatusRef.current;
    creditsRefreshStatusRef.current = stream.runStatus;
    if (!shouldRefreshCanvasCreditsAfterAgentTurn(previous, stream.runStatus)) return;
    void queryClient.invalidateQueries({ queryKey: ["credits"] });
  }, [queryClient, stream.runStatus]);
  const turnEndNoticeStatusRef = useRef(stream.runStatus);
  useEffect(() => {
    const previous = turnEndNoticeStatusRef.current;
    turnEndNoticeStatusRef.current = stream.runStatus;
    if (!shouldRefreshCanvasCreditsAfterAgentTurn(previous, stream.runStatus)) return;
    const conversationTitle = conversations.data?.data.find(
      (conversation) => conversation.id === activeConversationId,
    )?.title;
    void (async () => {
      try {
        const fresh = await getAgentProjectBudget(canvasId);
        queryClient.setQueryData(["agent-project-budget", canvasId], fresh);
        await acknowledgeAgentBudget(
          fresh,
          canvasId,
          t("agentSettings.remind", {
            spent: formatCredits(fresh.spentCents, 0),
            threshold: fresh.thresholdCredits,
          }),
          queryClient,
        );
        let settings = queryClient.getQueryData<AgentUserSettings>(
          agentQueryKeys.userSettings(),
        );
        if (!settings) {
          settings = await getAgentUserSettings();
          queryClient.setQueryData(agentQueryKeys.userSettings(), settings);
        }
        if (
          shouldSendAgentNotification({
            enabled: settings.browserNotificationsEnabled,
            permission:
              typeof Notification === "undefined" ? "unsupported" : Notification.permission,
            panelOpen: open,
            documentHidden: document.hidden,
          })
        ) {
          try {
            new Notification(
              "Agent",
              agentNotificationOptions({
                body: agentNotificationBody(conversationTitle, t("agentSettings.turnDone")),
                soundEnabled: settings.notificationSoundEnabled,
              }),
            );
          } catch {
            return;
          }
        }
      } catch {
        return;
      }
    })();
  }, [
    activeConversationId,
    canvasId,
    conversations.data?.data,
    open,
    queryClient,
    stream.runStatus,
    t,
  ]);
  const composer = useAgentComposerDraft({
    conversationId: activeConversationId,
    canvasId,
    canvasName,
    panelOpen: open,
    getNodes,
  });

  // Switching canvas or conversation drops the body text. The panel stays mounted across
  // both, and `draft` is not bucketed, so nothing else would clear it. Attachments /
  // node references / skill are reset inside useAgentComposerDraft, which owns them.
  // Only an existing → other conversation move counts: the send path creates a
  // conversation mid-flight, and clearing there would fight the failure restore.
  const composedForCanvasIdRef = useRef(canvasId);
  const composedForConversationIdRef = useRef(activeConversationId);
  useEffect(() => {
    const canvasChanged = composedForCanvasIdRef.current !== canvasId;
    const switchedConversation =
      Boolean(composedForConversationIdRef.current) &&
      composedForConversationIdRef.current !== activeConversationId;
    composedForCanvasIdRef.current = canvasId;
    composedForConversationIdRef.current = activeConversationId;
    if (canvasChanged || switchedConversation) setDraft("");
    if (switchedConversation) {
      setGenerationBatchAlreadyConfirmed(false);
      autoExecOnceRef.current = null;
    }
  }, [canvasId, activeConversationId]);

  useEffect(() => {
    if (!canvasSelectionHandlerRef) return;
    canvasSelectionHandlerRef.current = composer.notifyCanvasSelection;
    return () => {
      canvasSelectionHandlerRef.current = null;
    };
  }, [canvasSelectionHandlerRef, composer.notifyCanvasSelection]);

  useEffect(() => {
    if (!canvasNodesDeletedHandlerRef) return;
    canvasNodesDeletedHandlerRef.current = composer.notifyCanvasNodesDeleted;
    return () => {
      canvasNodesDeletedHandlerRef.current = null;
    };
  }, [canvasNodesDeletedHandlerRef, composer.notifyCanvasNodesDeleted]);

  const commitComposerBatchSuccess = (batch: ComposerSubmissionBatch) => {
    composer.commitBatchSuccess(batch);
    removeComposerBatchCleanup(batch.clientRequestId);
  };

  const commitComposerBatchSuccessByClientRequestId = (clientRequestId: string) => {
    const record = readComposerBatchCleanup(clientRequestId);
    if (!record) return;
    composer.commitBatchSuccessFromRecord(record);
    removeComposerBatchCleanup(clientRequestId);
  };

  const activeConversationIdRef = useRef(activeConversationId);
  useLayoutEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  const textModels = useMemo(
    () =>
      (bootstrap.data?.models ?? []).filter((m) => {
        if (m.mediaType !== "text") return false;
        // Gemini Agent LLM picker entry closed; keep Qwen only.
        const id = m.modelId.toLowerCase();
        return !id.includes("gemini");
      }),
    [bootstrap.data?.models],
  );
  const imageModels = useMemo(
    () => (bootstrap.data?.models ?? []).filter((m) => m.mediaType === "image"),
    [bootstrap.data?.models],
  );
  const videoModels = useMemo(
    () => (bootstrap.data?.models ?? []).filter((m) => m.mediaType === "video"),
    [bootstrap.data?.models],
  );

  const activeConversation =
    conversations.data?.data.find((c) => c.id === activeConversationId) ?? null;

  // Refresh clears in-memory activeConversationId; restore last (or newest) so history reappears.
  // Do not bounce away from a just-created id while the list is still refetching.
  useEffect(() => {
    if (!open) return;
    const list = conversations.data?.data ?? [];
    const nextId = nextActiveConversationId({
      activeConversationId,
      listIds: list.map((c) => c.id),
      storedId: loadPersistedConversationId(canvasId),
      listFetching: conversations.isFetching,
    });
    if (nextId === activeConversationId) return;
    setActiveConversationId(nextId);
  }, [
    open,
    canvasId,
    conversations.data?.data,
    conversations.isFetching,
    activeConversationId,
    setActiveConversationId,
  ]);

  useEffect(() => {
    if (!canvasId) return;
    persistActiveConversationId(canvasId, activeConversationId);
  }, [canvasId, activeConversationId]);

  const placement = useAgentNodePlacement({ getNodes, getViewport, fitView });
  const host = useAgentCanvasHost({
    canvasId,
    getNodes,
    setNodes,
    dispatchCommand,
    placement,
    flushCommands,
    getEdges,
    setEdges,
    dropPendingForCreatedNodes,
  });
  const { runBatch } = useAgentActionExecutor({
    canvasId,
    conversationId: activeConversationId,
    executionMode: (activeConversation?.executionMode as "auto" | "manual") ?? "manual",
    imageModelId: activeConversation?.imageModelId ?? null,
    videoModelId: activeConversation?.videoModelId ?? null,
    host,
    isRunActive: () =>
      stream.runStatus === "awaiting_action_result" ||
      stream.runStatus === "running",
      onQueueResultSynced: async ({ conversationId, runId, response }) => {
      if (conversationId && conversationId !== activeConversationId) return;
      // Settlement bubbles arrive on Action Result while SSE is already closed.
      if (Array.isArray(response.messages) && response.messages.length > 0) {
        stream.appendSettlementMessages(runId, response.messages);
      }
      // Consume server response; re-sync Run so retryAvailable is authoritative.
      // Earlier Runs of this conversation are still synced — an async generation that
      // only resolves now needs its terminal fact on the timeline. The Run in view can
      // change while this GET is in flight, so authority comes from the returned scope,
      // never from a reading taken before the await.
      const { run, scope } = await stream.syncRunSnapshot(runId);
      if (scope !== "current") return;
      const status = run ? String(run.status) : "";
      if (
        status === "completed" ||
        status === "partially_completed" ||
        status === "failed" ||
        status === "cancelled"
      ) {
        setPendingActions([], true);
        savePendingActions(activeConversationId, []);
        return;
      }
      if (!run || status !== "awaiting_action_result") return;
      setPendingActions((prev) => {
        const next = pruneStalePendingActions(
          mergePendingFromServerSnapshot(prev, run.actions ?? [], {
            runId,
            canvasIdFallback: canvasId,
            runStatus: "awaiting_action_result",
          }),
          { activeRunId: runId },
        );
        savePendingActions(activeConversationId, next);
        return next;
      }, true);
    },
  });

  const artifactsState = useAgentArtifacts(
    activeConversationId,
    open && Boolean(activeConversationId),
  );
  const refreshArtifacts = artifactsState.refresh;
  const chatTimeline = useMemo(
    () => buildAgentChatTimeline(stream.messages, artifactsState.artifacts),
    [stream.messages, artifactsState.artifacts],
  );

  const canvasMismatch = pendingActions.some(
    (a) => a.canvasId && a.canvasId !== canvasId,
  );

  const showPendingControls = shouldShowPendingActionControls({
    executionMode: activeConversation?.executionMode,
    liveActionProposeCount: stream.liveActionProposeCount,
    canvasMismatch,
    pending: pendingActions,
    generationBatchAlreadyConfirmed,
  });

  const activeBatchConfirm = extractGenerationBatchConfirm(stream.confirmation);

  const suppressWaitThinking =
    (showPendingControls && !actionBusy) ||
    (awaitingStale && stream.runStatus === "awaiting_action_result" && !actionBusy);

  const waitIndicatorParams = {
    runStatus: stream.runStatus,
    streamingText: stream.streamingText,
    plan: stream.plan,
    suppressThinking: suppressWaitThinking,
  };

  const pendingAllFailed =
    pendingActions.length > 0 &&
    pendingActions.every((a) => a.uiStatus === "failed");

  const executePending = async (opts?: { skipConfirmationGate?: boolean }) => {
    if (!pendingActions.length || actionBusy) return;
    if (canvasMismatch) {
      toast.error(t("agentChat.switchBackContinue"));
      return;
    }
    const toRun = actionsForContinue(pendingActions);
    if (!toRun.length) {
      toast.error(t("agentChat.nothingToContinue"));
      return;
    }
    setActionBusy(true);
    try {
      const summary = await runBatch(toRun, opts);
      const next = commitPendingAfterBatch(pendingActions, summary, {
        activeRunId: stream.activeRunId,
      });
      setPendingActions(next, true);
      savePendingActions(activeConversationId, next);
      await refreshArtifacts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("agentChat.runFailed"));
    } finally {
      setActionBusy(false);
    }
  };

  const retryFailedAction = async (action: FormalAction) => {
    if (actionBusy || canvasMismatch) {
      if (canvasMismatch) toast.error(t("agentChat.switchBackRetry"));
      return;
    }
    const retry = actionForRetry(action);
    if (!retry) {
      toast.error(t("agentChat.notRetryable"));
      return;
    }
    setActionBusy(true);
    try {
      const summary = await runBatch([retry], { skipConfirmationGate: true });
      const next = commitPendingAfterBatch(pendingActions, summary, {
        activeRunId: stream.activeRunId,
      });
      setPendingActions(next, true);
      savePendingActions(activeConversationId, next);
      await refreshArtifacts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("agentChat.retryFailed"));
    } finally {
      setActionBusy(false);
    }
  };

  const cancelPending = async () => {
    setAwaitingStale(false);
    // Always clear local sticky state first (covers already-terminal / other-run leftovers).
    setPendingActions([], true);
    savePendingActions(activeConversationId, []);
    if (
      stream.runStatus !== "awaiting_action_result" &&
      stream.runStatus !== "running"
    ) {
      return;
    }
    const result = await stream.dismissAwaitingActions(
      "user_cancelled_pending_actions",
    );
    if (!result.ok && result.error) {
      toast.error(result.error);
    }
  };

  useEffect(() => {
    autoExecOnceRef.current = null;
  }, [activeConversationId]);

  // Drop leftover pending from a previous run when a new run becomes active.
  useEffect(() => {
    if (!stream.activeRunId) return;
    setPendingActions((prev) => {
      const next = pruneStalePendingActions(prev, {
        activeRunId: stream.activeRunId,
      });
      if (next.length === prev.length) return prev;
      savePendingActions(activeConversationId, next);
      return next;
    }, true);
  }, [stream.activeRunId, activeConversationId, setPendingActions]);

  // Watchdog: while waiting on client action results with no busy batch, poll and
  // surface a recovery CTA so users are not stuck until refresh.
  useEffect(() => {
    if (stream.runStatus !== "awaiting_action_result" || !stream.activeRunId) {
      return;
    }
    if (actionBusy) return;
    const runId = stream.activeRunId;
    const poll = window.setInterval(() => {
      void stream.syncRunSnapshot(runId);
    }, 8_000);
    const staleTimer = window.setTimeout(() => setAwaitingStale(true), 45_000);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(staleTimer);
      setAwaitingStale(false);
    };
    // Depend on stream field slices only — full `stream` identity churn would reset the timers.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stream.runStatus / activeRunId / syncRunSnapshot
  }, [stream.runStatus, stream.activeRunId, actionBusy, stream.syncRunSnapshot]);

  // Collect proposed actions from stream / GET run restore into pending.
  // Server snapshot fields (retryAvailable, latest execution) take precedence.
  useEffect(() => {
    if (
      stream.runStatus === "completed" ||
      stream.runStatus === "failed" ||
      stream.runStatus === "cancelled"
    ) {
      // Terminal runs: clear sticky pending so failure bubbles are the only remnant.
      setPendingActions((prev) => {
        if (!prev.length) return prev;
        savePendingActions(activeConversationId, []);
        return [];
      }, true);
      return;
    }
    if (!stream.proposedActions.length || !stream.activeRunId) return;
    const local = loadPendingActions(activeConversationId);
    const formal = pruneStalePendingActions(
      mergePendingFromServerSnapshot(
        local,
        stream.proposedActions.map((a) => ({
          actionId: a.actionId,
          type: a.type,
          status: a.status,
          requiresConfirmation: a.requiresConfirmation,
          canvasId: a.canvasId,
          idempotencyKey: a.idempotencyKey,
          expiresAt: a.expiresAt,
          payloadSummary: a.payload,
          retryAvailable: a.retryAvailable,
          latestExecutionStatus: a.latestExecutionStatus,
          latestExecutionId: a.latestExecutionId,
          latestAttemptNo: a.latestAttemptNo,
          errorCode: a.errorCode,
          errorMessage: a.errorMessage,
        })),
        {
          runId: stream.activeRunId,
          canvasIdFallback: canvasId,
          runStatus:
            stream.runStatus === "awaiting_action_result"
              ? "awaiting_action_result"
              : stream.runStatus,
        },
      ),
      { activeRunId: stream.activeRunId },
    );
    setPendingActions(formal, true);
    savePendingActions(activeConversationId, formal);
  }, [
    setPendingActions,
    stream.proposedActions,
    stream.activeRunId,
    stream.runStatus,
    canvasId,
    activeConversationId,
  ]);

  // Auto mode / post-batch-confirm: execute once when entering awaiting_action_result.
  useEffect(() => {
    if (!open) return;
    if (stream.runStatus !== "awaiting_action_result") return;
    if (activeConversation?.executionMode === "manual" && !generationBatchAlreadyConfirmed) {
      return;
    }
    if (!pendingActions.length || !stream.activeRunId) return;
    const key = `${stream.activeRunId}:${pendingActions.map((a) => a.actionId).join(",")}`;
    if (autoExecOnceRef.current === key) return;
    // Skip auto if restored from GET/history (no live SSE action.proposed this session),
    // unless the user just confirmed the batch card this session.
    if (!stream.liveActionProposeCount && !generationBatchAlreadyConfirmed) return;
    autoExecOnceRef.current = key;
    startBatch(async () => {
      try {
        const summary = await runBatch(pendingActions, { skipConfirmationGate: true });
        const next = commitPendingAfterBatch(pendingActions, summary, { activeRunId: stream.activeRunId });
        setPendingActions(next, true);
        savePendingActions(activeConversationId, next);
        void refreshArtifacts();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("agentChat.retryFailed"));
      }
    });
  }, [
    open,
    stream.runStatus,
    stream.activeRunId,
    stream.liveActionProposeCount,
    pendingActions,
    setPendingActions,
    t,
    activeConversation?.executionMode,
    activeConversationId,
    generationBatchAlreadyConfirmed,
    runBatch,
    refreshArtifacts,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      setWidth(clampAgentPanelWidth(window.innerWidth - e.clientX));
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setWidth((current) => {
        const next = clampAgentPanelWidth(current);
        persistAgentPanelWidth(next);
        return next;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [setWidth]);

  const historyRevision = useMemo(() => {
    const rows = history.data?.data;
    if (!rows) return "";
    return rows
      .map((message) => `${message.id}\u0000${message.runId ?? ""}\u0000${message.content ?? ""}`)
      .join("\u0001");
  }, [history.data?.data]);

  useEffect(() => {
    if (!history.data?.data) return;
    if (isLiveAgentRunStatus(stream.runStatus) || stream.streamingText) return;
    void stream.restoreFromHistory(history.data.data);
    // Restore only when the conversation or the message bodies change.
    // A refetch with the same rows must not replay the thread.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by historyRevision
  }, [activeConversationId, historyRevision]);

  // Follow new content only while the user is parked at the bottom.
  // A wheel or touch that does not actually move the list keeps following,
  // so a short thread still scrolls when generation content arrives.
  useEffect(() => {
    stickToBottomRef.current = true;
    setJumpVisible(false);
  }, [activeConversationId, setJumpVisible]);

  useEffect(() => {
    const viewport = messageViewportRef.current;
    if (!viewport) return;
    lastScrollTopRef.current = viewport.scrollTop;
    lastScrollHeightRef.current = viewport.scrollHeight;

    const cancelStickRaf = () => {
      if (scrollStickRafRef.current == null) return;
      cancelAnimationFrame(scrollStickRafRef.current);
      scrollStickRafRef.current = null;
    };
    const releaseStick = () => {
      stickToBottomRef.current = false;
      cancelStickRaf();
    };
    const viewportDistance = () =>
      distanceFromBottom({
        scrollTop: viewport.scrollTop,
        scrollHeight: viewport.scrollHeight,
        clientHeight: viewport.clientHeight,
      });
    const pinToBottom = () => {
      if (!stickToBottomRef.current || suppressStickPinRef.current) return;
      assignProgrammaticScrollTop(viewport);
    };
    let leaveIntentRaf = 0;
    const noteUserScrollingUp = () => {
      if (viewport.scrollTop <= 1) return;
      if (viewportDistance() > 16) {
        releaseStick();
        return;
      }
      suppressStickPinRef.current = true;
      cancelStickRaf();
      const topBefore = viewport.scrollTop;
      if (leaveIntentRaf) cancelAnimationFrame(leaveIntentRaf);
      leaveIntentRaf = requestAnimationFrame(() => {
        leaveIntentRaf = 0;
        suppressStickPinRef.current = false;
        const movedUp = viewport.scrollTop < topBefore - 1;
        if (movedUp && viewportDistance() > 16) {
          releaseStick();
          syncJumpButton();
          return;
        }
        if (stickToBottomRef.current) pinToBottom();
      });
    };

    const nestedScrollerCanMoveUp = (target: EventTarget | null) => {
      if (!(target instanceof globalThis.Node)) return false;
      let node: globalThis.Node | null = target;
      while (node && node !== viewport) {
        if (node instanceof HTMLElement) {
          const overflowY = getComputedStyle(node).overflowY;
          if (
            (overflowY === "auto" || overflowY === "scroll") &&
            node.scrollHeight > node.clientHeight + 1 &&
            node.scrollTop > 1
          ) {
            return true;
          }
        }
        node = node.parentNode;
      }
      return false;
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0 && !nestedScrollerCanMoveUp(event.target)) noteUserScrollingUp();
    };
    let touchY = 0;
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? touchY;
      if (y > touchY + 2 && !nestedScrollerCanMoveUp(event.target)) noteUserScrollingUp();
      touchY = y;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== "ArrowUp" && event.key !== "PageUp" && event.key !== "Home") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (nestedScrollerCanMoveUp(event.target)) return;
      noteUserScrollingUp();
    };
    const syncJumpButton = () => {
      setJumpVisible(!stickToBottomRef.current && viewportDistance() > 16);
    };
    const onScroll = () => {
      const top = viewport.scrollTop;
      const height = viewport.scrollHeight;
      const previousTop = lastScrollTopRef.current;
      const previousHeight = lastScrollHeightRef.current;
      const pinTarget = programmaticTargetRef.current;
      const ownPin = programmaticScrollRef.current && isOwnPinScroll(top, pinTarget);
      if (programmaticScrollRef.current) {
        programmaticScrollRef.current = false;
        programmaticTargetRef.current = null;
      }
      lastScrollTopRef.current = top;
      lastScrollHeightRef.current = height;
      const wasStuck = stickToBottomRef.current;
      if (
        shouldReleaseStick({
          programmatic: ownPin,
          scrollTop: top,
          previousScrollTop: previousTop,
          scrollHeight: height,
          previousScrollHeight: previousHeight,
          clientHeight: viewport.clientHeight,
        })
      ) {
        releaseStick();
      } else if (viewportDistance() <= 16 && (wasStuck || !ownPin)) {
        // A pin that lands after the user already left must not turn follow back on.
        stickToBottomRef.current = true;
      }
      syncJumpButton();
    };
    if (!stickToBottomRef.current) syncJumpButton();

    viewport.addEventListener("wheel", onWheel, { passive: true });
    viewport.addEventListener("touchstart", onTouchStart, { passive: true });
    viewport.addEventListener("touchmove", onTouchMove, { passive: true });
    viewport.addEventListener("keydown", onKeyDown);
    viewport.addEventListener("scroll", onScroll, { passive: true });
    const content = viewport.firstElementChild;
    const resizeObserver =
      content && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            pinToBottom();
          })
        : null;
    if (content) resizeObserver?.observe(content);

    return () => {
      if (leaveIntentRaf) cancelAnimationFrame(leaveIntentRaf);
      programmaticScrollRef.current = false;
      programmaticTargetRef.current = null;
      suppressStickPinRef.current = false;
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("touchstart", onTouchStart);
      viewport.removeEventListener("touchmove", onTouchMove);
      viewport.removeEventListener("keydown", onKeyDown);
      viewport.removeEventListener("scroll", onScroll);
      resizeObserver?.disconnect();
    };
  }, [activeConversationId, open, assignProgrammaticScrollTop, setJumpVisible]);

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const viewport = messageViewportRef.current;
    if (!viewport) return;
    if (scrollStickRafRef.current != null) {
      cancelAnimationFrame(scrollStickRafRef.current);
    }
    scrollStickRafRef.current = requestAnimationFrame(() => {
      scrollStickRafRef.current = null;
      if (!stickToBottomRef.current || suppressStickPinRef.current) return;
      const el = messageViewportRef.current;
      if (!el) return;
      assignProgrammaticScrollTop(el);
      setJumpVisible(
        !stickToBottomRef.current &&
          distanceFromBottom({
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          }) > 16,
      );
    });
    return () => {
      if (scrollStickRafRef.current != null) {
        cancelAnimationFrame(scrollStickRafRef.current);
        scrollStickRafRef.current = null;
      }
    };
  }, [
    stream.messages,
    stream.streamingText,
    stream.runStatus,
    assignProgrammaticScrollTop,
    setJumpVisible,
  ]);

  const scrollMessagesToBottom = () => {
    const viewport = messageViewportRef.current;
    if (!viewport) return;
    stickToBottomRef.current = true;
    assignProgrammaticScrollTop(viewport);
    setJumpVisible(false);
  };

  const beginRenameConversation = (conversationId: string, title: string) => {
    renamingConversationIdRef.current = conversationId;
    setRenamingConversationId(conversationId);
    setRenameDraft(title);
  };

  const cancelRenameConversation = () => {
    renamingConversationIdRef.current = null;
    setRenamingConversationId(null);
  };

  const commitRenameConversation = async (conversationId: string) => {
    if (renamingConversationIdRef.current !== conversationId) return;
    renamingConversationIdRef.current = null;
    setRenamingConversationId(null);
    const next = renameDraft.trim().slice(0, 200);
    const current = (conversations.data?.data ?? []).find((c) => c.id === conversationId);
    if (!next) {
      toast.error(t("agentChat.titleRequired"));
      return;
    }
    if (next === (current?.title ?? "")) return;
    try {
      await updateConversation.mutateAsync({ id: conversationId, input: { title: next } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("agentChat.renameFailed"));
    }
  };

  const handleDeleteChat = async (conversationId: string) => {
    if (!window.confirm(t("agentChat.deleteConfirm"))) return;
    try {
      await deleteConversation.mutateAsync(conversationId);
      savePendingActions(conversationId, []);
      if (activeConversationId === conversationId) {
        const remaining = (conversations.data?.data ?? []).filter(
          (c) => c.id !== conversationId,
        );
        const nextId = remaining[0]?.id ?? null;
        stream.resetConversationLocal(nextId);
        setActiveConversationId(nextId);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("agentChat.deleteFailed"));
    }
  };

  const handleNewChat = async () => {
    try {
      if (!textModels[0] || !imageModels[0] || !videoModels[0]) {
        throw new Error(t("agentChat.catalogNotReady"));
      }
      const created = await createConversation.mutateAsync({
        title: DEFAULT_AGENT_CONVERSATION_TITLE,
        agentModelId: textModels[0].modelId,
        imageModelId: imageModels[0].modelId,
        videoModelId: videoModels[0].modelId,
        executionMode,
      });
      stream.resetConversationLocal(created.id);
      setActiveConversationId(created.id);
      setShowHistory(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("agentChat.createFailed"));
    }
  };

  const handleSend = async () => {
    // Outcome-unknown: only identical frozen retry — never mint new keys from live UI.
    if (stream.createRunOutcomeUnknown) {
      const pending = stream.getPendingCreateRunSubmission(activeConversationId);
      if (!pending) {
        toast.error(t("agentChat.nothingToRetry"));
        return;
      }
      const liveContent = draft.trim();
      if (liveContent && liveContent !== pending.content) {
        toast.message(
          stream.createRunBlockedMessage ??
            t("agentChat.sendPending"),
        );
        return;
      }
      try {
        const sendAttempt: CreateRunSendAttemptTracker = { enteredOutcomeUnknown: true };
        // Release the frozen batch the moment the server accepts, not when the stream ends.
        let released = false;
        const releaseOnAccepted = () => {
          if (released) return;
          released = true;
          commitComposerBatchSuccessByClientRequestId(pending.clientRequestId);
          setDraft("");
        };
        const result = await stream.retryPendingCreateRun(
          pending.conversationId,
          sendAttempt,
          releaseOnAccepted,
        );
        const effects = composerEffectsForSendResolution({
          accepted: released,
          resolution: result.outcome,
          enteredOutcomeUnknown: sendAttempt.enteredOutcomeUnknown,
        });
        if (effects.releaseBatch) releaseOnAccepted();
        if (!effects.keepCleanupRecord && !released) {
          removeComposerBatchCleanup(pending.clientRequestId);
        }
        if (result.blockedMessage) {
          toast.message(result.blockedMessage);
        }
      } catch (err) {
        // Non-structured interruption: keep pending cleanup record for another retry.
        const msg =
          err instanceof AgentApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : t("agentChat.retryFailed");
        toast.error(msg);
      }
      return;
    }

    if (stream.sendBlocked) return;

    const content = draft.trim();
    if (!content) return;
    if (!composer.canSend) {
      toast.error(t("agentChat.waitAttachments"));
      return;
    }
    try {
      if (!canCreateRun) {
        toast.error(tAgent("access.maintenance"));
        return;
      }
      if (!textModels[0] || !imageModels[0] || !videoModels[0]) {
        throw new Error(t("agentChat.catalogNotReady"));
      }

      let conversationId = activeConversationId;
      const conversationTitle = deriveAgentConversationTitle(content);
      if (!conversationId) {
        const created = await createConversation.mutateAsync({
          title: conversationTitle,
          agentModelId: textModels[0].modelId,
          imageModelId: imageModels[0].modelId,
          videoModelId: videoModels[0].modelId,
          executionMode,
        });
        conversationId = created.id;
        composer.adoptPendingDrafts(created.id);
        setActiveConversationId(created.id);
      } else {
        composer.adoptPendingDrafts(conversationId);
        if (shouldAutoTitleConversation(activeConversation?.title)) {
          updateConversation.mutate({ id: conversationId, input: { title: conversationTitle } });
        }
      }

      // Freeze immutable batch before Create Run V2 (nodes/attachments/skillSelection).
      const batch = composer.prepareBatch(content, conversationId);
      const persistedClientRequestId = batch.clientRequestId;
      persistComposerBatchCleanup(batch);
      const attachmentIdSet = new Set(batch.attachmentIds);
      const optimisticAttachments = composer.attachments
        .filter((a) => attachmentIdSet.has(a.attachmentId) && a.assetId)
        .map((a, index) => ({
          attachmentId: a.attachmentId,
          assetId: a.assetId!,
          mediaType: (a.mediaKind ?? "image") as "image" | "video" | "audio",
          displayName: a.displayName,
          order: typeof a.order === "number" ? a.order : index,
          ...(a.requestedRole ? { requestedRole: a.requestedRole } : {}),
          ...(a.localPreviewUrl && !a.localPreviewUrl.startsWith("blob:")
            ? { previewUrl: a.localPreviewUrl }
            : {}),
        }));
      const nodeIdSet = new Set(batch.nodeIds);
      const optimisticNodes = composer.nodes
        .filter((n) => nodeIdSet.has(n.nodeId))
        .map((n) => ({
          nodeId: n.nodeId,
          nodeType: n.nodeType,
          name: n.name,
          contentSummary: n.contentSummary,
          ...(n.localPreviewUrl && !n.localPreviewUrl.startsWith("blob:")
            ? { previewUrl: n.localPreviewUrl }
            : {}),
        }));
      const optimisticSkill = composer.selectedSkill
        ? {
            skillId: composer.selectedSkill.skillId,
            name: composer.selectedSkill.name,
          }
        : null;
      const sendAttempt: CreateRunSendAttemptTracker = { enteredOutcomeUnknown: false };
      // Phase 1 of the send contract. Once the server has accepted the Run the frozen
      // batch is spent, so its nodes / attachments / skill are released immediately —
      // waiting for the SSE stream would pin them for the whole reply. Nothing after
      // this point (stream drop, run failure, generation failure) puts them back.
      let released = false;
      const releaseOnAccepted = () => {
        if (released) return;
        released = true;
        commitComposerBatchSuccess(batch);
      };
      // Clear input as soon as the user message is frozen / about to send.
      // Non-success / exception paths restore `content` so body is never lost.
      setDraft("");
      try {
        const result = await stream.sendMessage({
          onAccepted: releaseOnAccepted,
          content: batch.content,
          canvasId: batch.canvasId,
          canvasContext: batch.canvasContext,
          conversationId,
          attachments: batch.attachments.length > 0 ? batch.attachments : undefined,
          skillSelection: batch.skillSelection,
          clientRequestId: batch.clientRequestId,
          clientMessageId: batch.clientMessageId,
          sendAttemptTracker: sendAttempt,
          optimisticDisplay: {
            ...(optimisticAttachments.length > 0
              ? { attachments: optimisticAttachments }
              : {}),
            ...(optimisticNodes.length > 0 ? { submittedNodes: optimisticNodes } : {}),
            ...(optimisticSkill ? { skillSelection: optimisticSkill } : {}),
          },
        });
        const effects = composerEffectsForSendResolution({
          accepted: released,
          resolution: result.outcome,
          enteredOutcomeUnknown: sendAttempt.enteredOutcomeUnknown,
        });
        // releaseOnAccepted is idempotent: normally onAccepted already ran.
        if (effects.releaseBatch) releaseOnAccepted();
        if (effects.restoreBody) setDraft(content);
        if (!effects.keepCleanupRecord && !released) {
          removeComposerBatchCleanup(persistedClientRequestId);
        }
        if (result.blockedMessage) {
          toast.message(result.blockedMessage);
        }
      } catch (sendErr) {
        const effects = composerEffectsForSendResolution({
          accepted: released,
          resolution: "exception",
          enteredOutcomeUnknown: sendAttempt.enteredOutcomeUnknown,
        });
        if (effects.restoreBody) setDraft(content);
        if (!effects.keepCleanupRecord && !released) {
          removeComposerBatchCleanup(persistedClientRequestId);
        }
        const msg = released
          ? // Thrown after acceptance: the Run stands, so this is a delivery problem,
            // not a send failure, and nothing submitted comes back.
            sendErr instanceof Error
            ? sendErr.message
            : t("agentChat.disconnected")
          : sendErr instanceof AgentApiError
            ? sendErr.message
            : sendErr instanceof Error
              ? sendErr.message
              : t("agentChat.sendFailed");
        toast.error(msg);
      }
    } catch (err) {
      const msg =
        err instanceof AgentApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t("agentChat.sendFailed");
      toast.error(msg);
    }
  };

  if (!open) return null;

  const mobile = typeof window !== "undefined" && window.innerWidth < 768;
  const panelWidth = mobile
    ? Math.min(window.innerWidth, 420)
    : clampAgentPanelWidth(width);

  return (
    <div
      className={cn(
        "fixed top-0 right-0 z-40 flex h-full min-w-0 flex-col border-l border-border/80 bg-card text-card-foreground shadow-2xl",
        "max-w-full",
        isResizing && "select-none",
      )}
      style={{ width: panelWidth }}
      role="dialog"
      aria-label={t("agentChat.panel")}
    >
      {!mobile ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("agentChat.resize")}
          aria-valuemin={AGENT_PANEL_MIN_WIDTH}
          aria-valuemax={AGENT_PANEL_MAX_WIDTH}
          aria-valuenow={Math.round(panelWidth)}
          className={cn(
            "absolute inset-y-0 left-0 z-20 w-3 -translate-x-1/2 cursor-col-resize touch-none",
            "flex items-stretch justify-center",
          )}
          onPointerDown={(e) => {
            e.preventDefault();
            draggingRef.current = true;
            setIsResizing(true);
            document.body.style.cursor = "col-resize";
            document.body.style.userSelect = "none";
          }}
        >
          <div
            className={cn(
              "h-full w-px bg-transparent transition-colors",
              "hover:bg-border",
              isResizing && "bg-primary/60",
            )}
          />
        </div>
      ) : null}

      <header className="flex items-center justify-between gap-2 border-b border-border/70 bg-card px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">Agent</span>
          <span className="text-[11px] text-muted-foreground truncate max-w-32">
            {!activeConversation || activeConversation.title == null
              ? t("agentChat.noConversation")
              : activeConversation.title === DEFAULT_AGENT_CONVERSATION_TITLE
                ? tAgent("conversation.new")
                : activeConversation.title}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t("agentSettings.open")}
            onClick={() => setSettingsOpen(true)}
          >
            <SlidersHorizontal className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t("agentChat.history")}
            onClick={() => {
              setHistoryNow(Date.now());
              setShowHistory((v) => !v);
            }}
          >
            <History className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t("agentChat.newChat")}
            onClick={() => void handleNewChat()}
          >
            <Plus className="size-4" />
          </Button>
          {stream.activeRunId &&
          (stream.runStatus === "running" ||
            stream.runStatus === "awaiting_action_result" ||
            stream.runStatus === "awaiting_input") ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={t("agentChat.reconnect")}
              onClick={() => void stream.reconnect(stream.activeRunId!)}
            >
              <RefreshCw className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t("agentChat.close")}
            onClick={() => setOpen(false)}
          >
            <X className="size-4" />
          </Button>
        </div>
      </header>

      {bootstrap.isError ? (
        <div className="m-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {(bootstrap.error as Error)?.message ?? t("agentChat.configFailed")}
        </div>
      ) : null}

      {showHistory ? (
        <AgentScrollArea className="max-h-48 border-b border-border">
          <div className="flex flex-col gap-0.5 p-2">
            {(conversations.data?.data ?? []).map((c) => {
              const activityIso = conversationActivityIso(c);
              const activityLabel = activityIso
                ? formatConversationActivityTime(activityIso, historyNow, activityLabels)
                : "";
              const activityAbsolute = activityIso
                ? formatConversationActivityAbsolute(activityIso, locale === "en" ? "en" : "zh-CN")
                : "";
              return (
              <div
                key={c.id}
                className={cn(
                  "flex items-center gap-1 rounded-md pr-1",
                  c.id === activeConversationId && "bg-muted",
                )}
              >
                {renamingConversationId === c.id ? (
                  <input
                    autoFocus
                    aria-label={t("agentChat.renameConversation", { title: displayConversationTitle(c.title) })}
                    value={renameDraft}
                    maxLength={200}
                    className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => void commitRenameConversation(c.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRenameConversation();
                      }
                    }}
                  />
                ) : (
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-muted"
                  onClick={() => {
                    if (c.id !== activeConversationId) {
                      stream.resetConversationLocal(c.id);
                      setActiveConversationId(c.id);
                    }
                    setShowHistory(false);
                  }}
                >
                  <span className={cn("min-w-0 flex-1 truncate", c.id === activeConversationId && "font-medium")}>
                    {displayConversationTitle(c.title)}
                  </span>
                  {activityLabel ? (
                    <time
                      dateTime={activityIso ?? undefined}
                      title={activityAbsolute || undefined}
                      className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                    >
                      {activityLabel}
                    </time>
                  ) : null}
                </button>
                )}
                {renamingConversationId === c.id ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={t("agentChat.renameConversation", { title: displayConversationTitle(c.title) })}
                  onClick={(e) => {
                    e.stopPropagation();
                    beginRenameConversation(c.id, c.title || "");
                  }}
                >
                  <Pencil className="size-3.5" />
                </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={t("agentChat.deleteConversation", { title: displayConversationTitle(c.title) })}
                  disabled={deleteConversation.isPending}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteChat(c.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              );
            })}
            {!conversations.data?.data?.length ? (
              <p className="px-2 py-3 text-xs text-muted-foreground">{t("agentChat.noHistory")}</p>
            ) : null}
          </div>
        </AgentScrollArea>
      ) : null}

      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <AgentScrollArea
          className="h-full min-h-0 min-w-0 overflow-x-hidden px-3 pr-5"
          viewportRef={messageViewportRef}
        >
          <div className="flex w-full min-w-0 max-w-full flex-col gap-3 overflow-x-hidden py-3">
            {!stream.messages.length &&
          !stream.streamingText &&
          resolveAgentWaitIndicator(waitIndicatorParams) === null ? (
            <AgentEmptyWelcome />
          ) : null}
          {(() => {
            const days = new Set<string>();
            return chatTimeline.map((item, index) => {
            const messageIso = item.kind === "message" ? persistedMessageIso(item.message) : null;
            const dayKey = messageIso ? messageDayKey(messageIso) : null;
            const showDay = Boolean(dayKey && !days.has(dayKey));
            if (dayKey) days.add(dayKey);
            return item.kind === "message" ? (
              <div key={item.message.id} className="flex min-w-0 flex-col gap-2">
                {showDay && messageIso ? (
                  <div className="flex justify-center py-1">
                    <span className="text-[11px] text-muted-foreground">
                      {formatMessageDayLabel(messageIso, historyNow, dayLabels)}
                    </span>
                  </div>
                ) : null}
              <AgentMessageBubble
                message={item.message}
                hideClock={deferGenerationResultClock(chatTimeline, index)}
                suppressPendingBatchConfirm={
                  Boolean(
                    activeBatchConfirm &&
                      parseGenerationBatchConfirmStructuredContent(
                        item.message.structuredContent,
                      )?.batchId === activeBatchConfirm.batchId,
                  )
                }
              />
              </div>
            ) : (
              <AgentArtifactCard
                key={`art:${String(item.artifact.artifactId ?? item.artifact.id)}`}
                artifact={item.artifact}
                createdAt={generationResultClockIso(chatTimeline, index)}
                canvasId={canvasId}
                setNodes={setNodes}
                dispatchCommand={dispatchCommand}
                placement={placement}
                nodeExists={getNodes().some(
                  (node) => node.id === item.artifact.generationNodeId,
                )}
                onLocate={() => {
                  const nodeId = item.artifact.generationNodeId;
                  if (!nodeId) return;
                  const node = getNodes().find((candidate) => candidate.id === nodeId);
                  if (!node) return;
                  setNodes((nodes) =>
                    nodes.map((candidate) => ({
                      ...candidate,
                      selected: candidate.id === nodeId,
                    })),
                  );
                  placement.revealIfOffscreen(node.position);
                }}
                syncErrorMessage={
                  artifactsState.syncErrorByArtifactId[
                    String(item.artifact.artifactId ?? item.artifact.id ?? "")
                  ]?.message ?? null
                }
                onRetrySync={() => {
                  const aid = String(
                    item.artifact.artifactId ?? item.artifact.id ?? "",
                  );
                  if (aid) void artifactsState.retryArtifactSync(aid);
                }}
                onUpdated={(next) => {
                  artifactsState.setArtifacts((prev) =>
                    prev.map((a) =>
                      String(a.artifactId ?? a.id) ===
                      String(next.artifactId ?? next.id)
                        ? next
                        : a,
                    ),
                  );
                }}
              />
            );
            });
          })()}
          <AgentStreamingBubble text={stream.streamingText} />
          <AgentWaitIndicator
            kind={resolveAgentWaitIndicator(waitIndicatorParams)}
            label={(() => {
              const waitKey = resolveAgentWaitLabelKey(waitIndicatorParams);
              return waitKey ? tAgent(waitKey) : null;
            })()}
          />
          {awaitingStale &&
          stream.runStatus === "awaiting_action_result" &&
          stream.activeRunId &&
          !actionBusy ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p className="font-medium text-amber-900 dark:text-amber-100">
                {t("agentChat.stalled")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("agentChat.syncOrCancel")}
              </p>
              <div className="mt-3 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => void cancelPending()}
                  className="px-1 text-sm text-foreground/80 transition-colors hover:text-foreground"
                >
                  {t("agentChat.cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAwaitingStale(false);
                    void stream.syncRunSnapshot(stream.activeRunId!);
                  }}
                  className="h-9 rounded-full bg-white px-5 text-sm font-medium text-black"
                >
                  {t("agentChat.syncStatus")}
                </button>
              </div>
            </div>
          ) : null}
          {showPendingControls ? (
            <div className="rounded-lg border border-border bg-card p-3 text-sm">
              <p className="font-medium">
                {pendingAllFailed
                  ? t("agentChat.actionFailed")
                  : activeConversation?.executionMode === "manual" ||
                      !stream.liveActionProposeCount
                    ? t("agentChat.pendingActions")
                    : t("agentChat.runningActions")}
              </p>
              {canvasMismatch ? (
                <p className="mt-1 text-xs text-amber-600">
                  {t("agentChat.switchedCanvas")}
                </p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  {pendingAllFailed
                    ? t("agentChat.retryOrCancel")
                    : !stream.liveActionProposeCount
                      ? t("agentChat.confirmAfterRestore")
                      : activeConversation?.executionMode === "manual"
                        ? t("agentChat.manualMode")
                        : t("agentChat.autoMode")}
                </p>
              )}
              <ul className="mt-2 flex flex-col gap-1.5 text-muted-foreground">
                {pendingActions.map((a) => (
                  <li
                    key={a.actionId}
                    className="rounded-md bg-muted/60 px-2 py-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-foreground">{a.type}</span>
                        <span className="ml-2">
                          {tAgent(pendingActionStatusLabelKey(a.uiStatus))}
                          {a.uiStatus === "failed" && isPendingActionRetryable(a)
                            ? t("agentChat.canRetrySuffix")
                            : a.uiStatus === "failed"
                              ? t("agentChat.cannotRetrySuffix")
                              : ""}
                        </span>
                        {a.lastError?.message ? (
                          <span className="mt-0.5 block text-[11px] text-destructive">
                            {a.lastError.message}
                          </span>
                        ) : null}
                        {a.uiStatus === "unknown" ? (
                          <span className="mt-0.5 block text-[11px] text-amber-600">
                            {t("agentChat.unknownResult")}
                          </span>
                        ) : null}
                      </div>
                      {isPendingActionRetryable(a) ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 shrink-0 px-2 text-[11px]"
                          disabled={actionBusy || canvasMismatch}
                          onClick={() => void retryFailedAction(a)}
                        >
                          {t("agentChat.retry")}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void cancelPending()}
                  className="px-1 text-sm text-foreground/80 transition-colors hover:text-foreground disabled:opacity-50"
                >
                  {t("agentChat.cancel")}
                </button>
                <button
                  type="button"
                  disabled={
                    actionBusy ||
                    canvasMismatch ||
                    actionsForContinue(pendingActions).length === 0
                  }
                  onClick={() =>
                    void executePending({ skipConfirmationGate: true })
                  }
                  className="h-9 rounded-full bg-white px-5 text-sm font-medium text-black transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("agentChat.continueRun")}
                </button>
              </div>
            </div>
          ) : null}
          {stream.createRunOutcomeUnknown ? (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <p>{t("agentChat.sendPendingShort")}</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => void handleSend()}
              >
                {t("agentChat.retrySend")}
              </Button>
            </div>
          ) : stream.error &&
            !stream.messages.some(
              (m) => m.role === "assistant" && m.content === stream.error,
            ) ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {stream.error}
            </div>
          ) : null}
          <div ref={listEndRef} />
        </div>
        </AgentScrollArea>
        <AgentMessageOutlineRail
          messages={stream.messages}
          viewportRef={messageViewportRef}
        />
        {showJumpToBottom ? (
          <button
            type="button"
            aria-label={t("agentChat.scrollToBottom")}
            onClick={scrollMessagesToBottom}
            className="absolute bottom-3 left-1/2 z-20 inline-flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-white/15 bg-zinc-900 text-white shadow-md hover:bg-zinc-800"
          >
            <ArrowDown className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        ) : null}
      </div>

      {activeBatchConfirm ? (
        <div className="border-t border-white/10 bg-zinc-950 px-2.5 py-2 dark:bg-black/70">
          <GenerationBatchConfirmCard
            key={activeBatchConfirm.batchId}
            batch={activeBatchConfirm}
            interactive
            disabled={stream.resuming}
            onConfirm={(edits) => {
              setGenerationBatchAlreadyConfirmed(true);
              void stream.resume(
                resolveConfirmationOptionId(
                  stream.confirmation,
                  GENERATION_BATCH_OPTION_IDS.confirm,
                ),
                edits,
              );
            }}
            onCancel={() => {
              setGenerationBatchAlreadyConfirmed(false);
              void stream.resume(
                resolveConfirmationOptionId(
                  stream.confirmation,
                  GENERATION_BATCH_OPTION_IDS.cancel,
                ),
              );
            }}
          />
        </div>
      ) : stream.capabilityParameterForm ? (
        <div className="border-t border-white/10 bg-zinc-950 px-2.5 py-2 dark:bg-black/70">
          <CapabilityParameterCard
            key={`${stream.capabilityParameterInterruptId ?? ""}:${stream.capabilityParameterForm.contractVersion}:${stream.capabilityParameterForm.fields.map((f) => f.fieldKey).join(",")}`}
            interruptId={String(stream.capabilityParameterInterruptId ?? "")}
            form={stream.capabilityParameterForm}
            disabled={stream.resuming}
            expired={stream.capabilityParameterExpired}
            projectId={canvasId}
            onConfirm={(payload) =>
              void stream.resumeCapabilityParameters({
                intent: "confirm",
                answers: payload.answers,
                skippedFieldKeys: payload.skippedFieldKeys,
                rememberProviderDefaults: payload.rememberProviderDefaults,
              })
            }
            onCancel={() => void stream.resumeCapabilityParameters({ intent: "cancel" })}
          />
        </div>
      ) : stream.confirmation && !activeBatchConfirm ? (
        <div className="border-t border-white/10 bg-zinc-950 px-2.5 py-2 dark:bg-black/70">
          {(() => {
            const batchProgress = extractGenerationBatchProgress(stream.confirmation);
            if (batchProgress) {
              return (
                <GenerationBatchProgressCard
                  progress={batchProgress}
                  interactive
                  disabled={stream.resuming}
                  onAcceptPartial={() =>
                    void stream.resume(
                      resolveConfirmationOptionId(
                        stream.confirmation,
                        GENERATION_BATCH_OPTION_IDS.acceptPartial,
                      ),
                    )
                  }
                  onRetryFailed={() =>
                    void stream.resume(
                      resolveConfirmationOptionId(
                        stream.confirmation,
                        GENERATION_BATCH_OPTION_IDS.retryFailed,
                      ),
                    )
                  }
                  onCancel={() =>
                    void stream.resume(
                      resolveConfirmationOptionId(
                        stream.confirmation,
                        GENERATION_BATCH_OPTION_IDS.cancel,
                      ),
                    )
                  }
                />
              );
            }
            return (
              <AgentConfirmationCard
                confirmation={stream.confirmation}
                disabled={stream.resuming}
                onSelect={(optionId) => void stream.resume(optionId)}
              />
            );
          })()}
        </div>
      ) : (
      <AgentComposer
        value={draft}
        onChange={setDraft}
        onSend={() => void handleSend()}
        onStop={() => void stream.stop()}
        runStatus={stream.runStatus}
        activeRunId={stream.activeRunId}
        sendBlocked={stream.sendBlocked}
        createRunBlocked={!canCreateRun}
        createRunBlockedMessage={tAgent("access.maintenance")}
        createRunOutcomeUnknown={stream.createRunOutcomeUnknown}
        disabled={bootstrap.isLoading || createConversation.isPending}
        conversation={activeConversation}
        textModels={textModels}
        imageModels={imageModels}
        videoModels={videoModels}
        officialSkills={officialSkills.data?.data ?? []}
        userSkills={userSkills.data?.data ?? []}
        settingsDisabled={!activeConversation || stream.sendBlocked}
        onSkillsRefresh={() => invalidateSkills()}
        onSkillDeleted={(id) => {
          if (composer.selectedSkill?.skillId === id) {
            composer.selectSkill(null);
          }
        }}
        nodes={composer.nodes}
        onRemoveNode={composer.removeNode}
        attachments={composer.attachments}
        attachmentsCanSend={composer.canSend}
        onRemoveAttachment={composer.removeAttachment}
        onReorderAttachments={composer.reorderAttachments}
        draftSkill={composer.selectedSkill}
        onSelectDraftSkill={(skill) => composer.selectSkill(skill)}
        onClearDraftSkill={() => composer.selectSkill(null)}
        projectId={canvasId}
        onUploadAttachmentFile={async (file) => {
          const result = await composer.addFromUpload({
            file,
            uploader: (f) => uploadLocalFileAsAsset(f, canvasId),
          });
          if (!result.ok) {
            if (result.reason === "max") toast.error(t("agentChat.maxAttachments"));
            else if (result.reason === "upload_failed") {
              toast.error(result.message ?? t("agentChat.uploadFailed"));
            }
          }
        }}
        onSelectLibraryAsset={(asset) => {
          const result = composer.addFromLibrary(asset);
          if (!result.ok) {
            if (result.reason === "duplicate") toast.message(t("agentChat.attachmentExists"));
            else if (result.reason === "max") toast.error(t("agentChat.maxAttachments"));
          }
        }}
        onSettingsChange={(patch) => {
          if (!activeConversationId) return;
          const targetId = activeConversationId;
          // Skill is Composer-draft only — never Conversation PATCH.
          updateConversation.mutate(
            { id: targetId, input: patch, domain: "general" },
            {
              onError: (err) => {
                if (activeConversationIdRef.current !== targetId) return;
                toast.error(err instanceof Error ? err.message : t("agentChat.updateFailed"));
              },
            },
          );
        }}
      />
      )}
    </div>
  );
}
