"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslations } from "next-intl";
import type { Edge, Node } from "@xyflow/react";
import { createFlowNode, type FlowNodeData } from "@canvas/lib/flow/nodeFactory";
import { nextDefaultNodeName, nodeNamesOfType } from "@canvas/lib/flow/defaultNodeName";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { flushCreatedNodesBeforeTask } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { buildAgentGeneratingNodeData } from "@canvas/lib/agent/generation-snapshot";
import { resolveCanvasSaveFailureNodeId } from "@canvas/lib/agent/artifact-task-error";
import {
  dispatchNodeDataPatch,
  toApplyServerSync,
  toCreateNodeCommand,
} from "@canvas/lib/flow/toCanvasCommands";
import { plainTextToRichTextDoc } from "@canvas/lib/flow/textNodeRichText";
import type { AgentNodePlacement } from "@canvas/hooks/agent/useAgentNodePlacement";
import { generateImage, generateVideo } from "@canvas/lib/api/generate";
import { getAsset } from "@canvas/lib/api/assets";
import { useProviders } from "@canvas/hooks/api/useProviders";
import { videoHasSoundDefault } from "@canvas/lib/agent/action-executor/video-request-builder";
import {
  executeActionBatch,
  flushActionResultQueue,
  resolveAgentClientUserId,
  type FormalAction,
  type ActionCanvasHost,
  type ActionExecutionContext,
  type BatchExecutionSummary,
} from "@canvas/lib/agent/action-executor";
import {
  resolveImageInputFromAssets,
  resolveOrderedImageSourceAssetIds,
} from "@canvas/lib/agent/action-executor/handlers/generate-image";
import { submitAgentActionResult } from "@canvas/lib/api/agent";
import type { ActionResultResponse } from "@canvas/lib/api/agent";

const IDEMPOTENCY_NODE_KEY = "takeflow:agent-action-node-idempotency:v1";

function loadIdempotencyMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(IDEMPOTENCY_NODE_KEY) ?? "{}") as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

function saveIdempotency(key: string, nodeId: string) {
  if (typeof window === "undefined") return;
  const map = loadIdempotencyMap();
  map[key] = nodeId;
  try {
    localStorage.setItem(IDEMPOTENCY_NODE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function useAgentCanvasHost(params: {
  canvasId: string;
  getNodes: () => Node[];
  setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  dispatchCommand?: (action: CanvasAction) => void;
  placement?: AgentNodePlacement;
  flushCommands?: () => Promise<void>;
  getEdges?: () => Edge[];
  setEdges?: (updater: (edges: Edge[]) => Edge[]) => void;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
}): ActionCanvasHost {
  const {
    canvasId,
    getNodes,
    setNodes,
    dispatchCommand,
    placement,
    flushCommands,
    getEdges,
    setEdges,
    dropPendingForCreatedNodes,
  } = params;
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const canvasIdRef = useRef(canvasId);
  useEffect(() => {
    canvasIdRef.current = canvasId;
  }, [canvasId]);

  return useMemo(
    () => {
      const markMediaNodeFailed: ActionCanvasHost["markMediaNodeFailed"] = async ({
        nodeId,
        error,
      }) => {
        if (!getNodes().some((node) => node.id === nodeId)) return;
        if (dispatchCommand) {
          dispatchNodeDataPatch(dispatchCommand, canvasId, nodeId, {
            status: "failed",
            error,
          });
          return;
        }
        setNodes((prev) =>
          prev.map((node) =>
            node.id === nodeId
              ? { ...node, data: { ...node.data, status: "failed", error } }
              : node,
          ),
        );
      };

      return {
      findNode: (nodeId: string) => {
        const n = getNodes().find((x) => x.id === nodeId);
        return n ? { id: n.id, type: n.type } : null;
      },
      addTextNode: async ({ name, text, idempotencyKey }) => {
        const existing = loadIdempotencyMap()[idempotencyKey];
        if (existing && getNodes().some((n) => n.id === existing)) {
          return { nodeId: existing };
        }
        const position = placement
          ? placement.nextPosition()
          : { x: 120 + Math.random() * 40, y: 120 + Math.random() * 40 };
        const node = createFlowNode("textNode", position, {
          data: {
            name,
            result: text,
            richText: plainTextToRichTextDoc(text),
            status: "idle",
            prompt: "",
          },
        });
        if (dispatchCommand) {
          dispatchCommand(toCreateNodeCommand(canvasId, node, "user"));
        } else {
          setNodes((prev) => [...prev, node]);
        }
        saveIdempotency(idempotencyKey, node.id);
        placement?.revealIfOffscreen(position);
        return { nodeId: node.id };
      },
      updateTextNode: async ({ nodeId, text, idempotencyKey }) => {
        void idempotencyKey;
        const found = getNodes().find((n) => n.id === nodeId);
        if (!found) throw new Error("节点不存在");
        if (found.type && found.type !== "textNode") {
          throw new Error("节点类型不是文本");
        }
        // Keep result + richText in sync: TextNode display prefers richText when present.
        const richText = plainTextToRichTextDoc(text);
        if (dispatchCommand) {
          dispatchNodeDataPatch(dispatchCommand, canvasId, nodeId, {
            result: text,
            richText,
          });
        } else {
          setNodes((prev) =>
            prev.map((n) =>
              n.id === nodeId
                ? { ...n, data: { ...n.data, result: text, richText } }
                : n,
            ),
          );
        }
        return { nodeId };
      },
      createGeneratingMediaNode: async ({
        mediaType,
        idempotencyKey,
        generationData,
        shotTitle,
      }) => {
        const existingId = loadIdempotencyMap()[idempotencyKey];
        if (existingId && getNodes().some((node) => node.id === existingId)) {
          return { ok: true, nodeId: existingId };
        }
        const position = placement ? placement.nextPosition() : { x: 160, y: 160 };
        const nodeType: NodeType = mediaType === "video" ? "videoNode" : "imageNode";
        const data = buildAgentGeneratingNodeData({
          mediaType,
          generationData,
          shotTitle,
        }) as Partial<FlowNodeData>;
        const hasShotTitle = typeof shotTitle === "string" && shotTitle.trim().length > 0;
        const sequencedName = hasShotTitle
          ? null
          : nextDefaultNodeName(nodeType, nodeNamesOfType(getNodes(), nodeType));
        const node = createFlowNode(nodeType, position, {
          data: sequencedName ? { ...data, name: sequencedName } : data,
        });
        if (dispatchCommand) {
          dispatchCommand(toCreateNodeCommand(canvasId, node, "user"));
        } else {
          setNodes((prev) => [...prev, node]);
        }
        placement?.revealIfOffscreen(position);
        let rolledBack = false;
        const flushed = await flushCreatedNodesBeforeTask({
          flushCommands,
          createdNodeIds: [node.id],
          getNodes,
          getEdges: getEdges ?? (() => []),
          setNodes: (updater) => {
            rolledBack = true;
            setNodes(updater);
          },
          setEdges: setEdges ?? (() => {}),
          dropPendingForCreatedNodes,
          saveError: new Error(tTools("toast.saveFailed")),
          t: tTools,
        });
        if (!flushed) {
          const keptNodeId = resolveCanvasSaveFailureNodeId({
            nodeId: node.id,
            rolledBack,
            nodeStillPresent: getNodes().some((item) => item.id === node.id),
          });
          if (!keptNodeId) return { ok: false, nodeId: null };
          await markMediaNodeFailed({ nodeId: keptNodeId, error: tTools("toast.saveFailed") });
          saveIdempotency(idempotencyKey, keptNodeId);
          return { ok: false, nodeId: keptNodeId };
        }
        saveIdempotency(idempotencyKey, node.id);
        return { ok: true, nodeId: node.id };
      },
      bindMediaNodeTask: async ({ nodeId, taskId }) => {
        if (!getNodes().some((node) => node.id === nodeId)) return;
        if (dispatchCommand) {
          dispatchCommand(toApplyServerSync(nodeId, { task_id: taskId, status: "pending" }));
          return;
        }
        setNodes((prev) =>
          prev.map((node) =>
            node.id === nodeId
              ? { ...node, data: { ...node.data, task_id: taskId, status: "pending" } }
              : node,
          ),
        );
      },
      markMediaNodeFailed,
      generateImageOnNode: async ({
        nodeId,
        modelId,
        prompt,
        mode,
        sourceAssetIds,
        sourceAssets,
        resolvedInputAssetIds,
        resolvedInputImages,
        options,
        idempotencyKey,
      }) => {
        void idempotencyKey;
        const consistency = resolveOrderedImageSourceAssetIds({
          mode,
          sourceAssetIds,
          sourceAssets,
        });
        if (!consistency.ok) {
          throw new Error(consistency.message);
        }

        let inputAssetIds: string[] | undefined;
        let inputImages: string[] | undefined;
        if (consistency.mode === "image-to-image") {
          if (
            Array.isArray(resolvedInputAssetIds) &&
            Array.isArray(resolvedInputImages) &&
            resolvedInputAssetIds.length === consistency.sourceAssetIds.length &&
            resolvedInputImages.length === consistency.sourceAssetIds.length &&
            resolvedInputAssetIds.every((id, i) => id === consistency.sourceAssetIds[i])
          ) {
            inputAssetIds = resolvedInputAssetIds;
            inputImages = resolvedInputImages;
          } else {
            const resolved = await resolveImageInputFromAssets(
              consistency.sourceAssetIds,
              getAsset,
            );
            inputAssetIds = resolved.inputAssetIds;
            inputImages = resolved.inputImages;
          }
        }

        const aspectRatio =
          typeof options.aspectRatio === "string" ? options.aspectRatio : undefined;
        const resolution =
          typeof options.resolution === "string" ? options.resolution : undefined;
        const qualityRaw = options.quality;
        const quality =
          qualityRaw === "low" || qualityRaw === "medium" || qualityRaw === "high"
            ? qualityRaw
            : undefined;

        const { taskId } = await generateImage({
          provider: modelId,
          mode: consistency.mode,
          prompt,
          aspectRatio,
          resolution,
          quality,
          imageCount: 1,
          inputAssetIds,
          inputImages,
          nodeId,
          projectId: canvasIdRef.current,
        });
        return { taskId };
      },
      generateVideoOnNode: async ({
        nodeId,
        modelId,
        prompt,
        mode,
        duration,
        aspectRatio,
        resolution,
        hasSound,
        inputImages,
        inputVideos,
        inputAudios,
        inputAssetIds,
        inputVideoDuration,
        inputAudioDuration,
        inputVideoDurations,
        inputAudioDurations,
        idempotencyKey,
      }) => {
        void idempotencyKey;
        const { taskId } = await generateVideo({
          provider: modelId,
          prompt,
          mode,
          duration,
          aspectRatio,
          resolution,
          hasSound,
          inputImages,
          inputVideos,
          inputAudios,
          inputAssetIds,
          inputVideoDuration,
          inputAudioDuration,
          inputVideoDurations,
          inputAudioDurations,
          nodeId,
          projectId: canvasIdRef.current,
        });
        return { taskId };
      },
      };
    },
    [
      canvasId,
      getNodes,
      setNodes,
      dispatchCommand,
      placement,
      flushCommands,
      getEdges,
      setEdges,
      dropPendingForCreatedNodes,
      tTools,
    ],
  );
}

export function useAgentActionExecutor(params: {
  canvasId: string;
  conversationId: string | null;
  executionMode: "auto" | "manual";
  imageModelId: string | null;
  videoModelId: string | null;
  host: ActionCanvasHost;
  isRunActive: () => boolean;
  /**
   * Called after a queued Action Result is successfully posted (no business replay).
   * Must ignore when conversation/run no longer matches.
   */
  onQueueResultSynced?: (info: {
    conversationId: string | null;
    runId: string;
    actionId: string;
    response: ActionResultResponse;
  }) => void | Promise<void>;
}) {
  const { data: providers = [] } = useProviders();
  const providersRef = useRef(providers);
  const executingRef = useRef(false);
  const canvasIdRef = useRef(params.canvasId);
  const conversationIdRef = useRef(params.conversationId);
  const executionModeRef = useRef(params.executionMode);
  const imageModelIdRef = useRef(params.imageModelId);
  const videoModelIdRef = useRef(params.videoModelId);
  const hostRef = useRef(params.host);
  const isRunActiveRef = useRef(params.isRunActive);
  const onQueueResultSyncedRef = useRef(params.onQueueResultSynced);

  useEffect(() => {
    providersRef.current = providers;
  }, [providers]);
  useEffect(() => {
    canvasIdRef.current = params.canvasId;
  }, [params.canvasId]);
  useEffect(() => {
    conversationIdRef.current = params.conversationId;
  }, [params.conversationId]);
  useEffect(() => {
    executionModeRef.current = params.executionMode;
  }, [params.executionMode]);
  useEffect(() => {
    imageModelIdRef.current = params.imageModelId;
  }, [params.imageModelId]);
  useEffect(() => {
    videoModelIdRef.current = params.videoModelId;
  }, [params.videoModelId]);
  useEffect(() => {
    hostRef.current = params.host;
  }, [params.host]);
  useEffect(() => {
    isRunActiveRef.current = params.isRunActive;
  }, [params.isRunActive]);
  useEffect(() => {
    onQueueResultSyncedRef.current = params.onQueueResultSynced;
  }, [params.onQueueResultSynced]);

  const report = useCallback(
    async (
      runId: string,
      actionId: string,
      body: Parameters<typeof submitAgentActionResult>[2],
    ): Promise<ActionResultResponse> => {
      return submitAgentActionResult(runId, actionId, body);
    },
    [],
  );

  const runBatch = useCallback(
    async (
      actions: FormalAction[],
      opts?: { skipConfirmationGate?: boolean },
    ): Promise<BatchExecutionSummary> => {
      if (executingRef.current) {
        return { stoppedEarly: true, results: [] };
      }
      executingRef.current = true;
      try {
        const ctx: ActionExecutionContext = {
          canvasId: canvasIdRef.current,
          conversationId: conversationIdRef.current,
          executionMode: executionModeRef.current,
          imageModelId: imageModelIdRef.current,
          videoModelId: videoModelIdRef.current,
          userId: resolveAgentClientUserId(),
          host: hostRef.current,
          isRunActive: () => isRunActiveRef.current(),
          getCurrentCanvasId: () => canvasIdRef.current,
          resolveVideoSoundDefault: (modelId) =>
            videoHasSoundDefault(providersRef.current.find((item) => item.id === modelId)),
        };
        const summary = await executeActionBatch(actions, ctx, report, opts);
        // Immediate Action Result POSTs close the SSE at awaiting_action_result.
        // Sync Run from GET so the UI leaves "thinking" when the server is terminal.
        for (const row of summary.results) {
          if (!row.reported) continue;
          const action = actions.find((a) => a.actionId === row.actionId);
          if (!action) continue;
          await onQueueResultSyncedRef.current?.({
            conversationId: conversationIdRef.current,
            runId: action.runId,
            actionId: row.actionId,
            response: {
              runStatus: row.runStatus ?? null,
              actionStatus: row.actionStatus ?? null,
              retryAvailable: row.retryAvailable,
              messages: row.messages,
            },
          });
        }
        return summary;
      } finally {
        executingRef.current = false;
        const userId = resolveAgentClientUserId() ?? undefined;
        const flush = await flushActionResultQueue(
          (runId, actionId, body) =>
            submitAgentActionResult(runId, actionId, body as never),
          userId ? { userId } : undefined,
        );
        for (const row of flush.results) {
          const expectedCid = conversationIdRef.current;
          if (
            row.item.conversationId &&
            expectedCid &&
            row.item.conversationId !== expectedCid
          ) {
            continue;
          }
          const response = (row.response ?? {}) as ActionResultResponse;
          await onQueueResultSyncedRef.current?.({
            conversationId: row.item.conversationId ?? expectedCid,
            runId: row.item.runId,
            actionId: row.item.actionId,
            response,
          });
        }
      }
    },
    [report],
  );

  return { runBatch };
}
