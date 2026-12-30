"use client";

import { createUuid as createBatchUuid } from "@canvas/lib/id";
import { useMemo, useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import type { Edge, Node } from "@xyflow/react";
import { toast } from "sonner";

import {
  submitFlowMutations,
  submitFlowOperations,
} from "@canvas/lib/api/flow";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import {
  createFlowCanvasCommandController,
  type CommandHistoryEntry,
  type DispatchCommandOptions,
  type FlowCanvasCommandController,
} from "@canvas/lib/flow/flowCanvasCommandController";
import {
  createFlowCommandQueue,
  type FlowCommandQueueStatus,
} from "@canvas/lib/flow/flowCommandQueue";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";

export type UseFlowCanvasCommandsParams = {
  projectId: string;
  nodes: Node[];
  edges: Edge[];
  setNodes: (nodes: Node[]) => void;
  setEdges: (edges: Edge[]) => void;
  requestScope?: FlowProjectRequestScope;
};

export type UseFlowCanvasCommandsResult = {
  dispatchCommand: (action: CanvasAction, options?: DispatchCommandOptions) => void;
  dispatchCommands: (actions: readonly CanvasAction[], options?: DispatchCommandOptions) => void;
  submitOperation: (command: PersistedCanvasCommand) => Promise<boolean>;
  hydrateProject: (
    projectId: string,
    nodes: Node[],
    edges: Edge[],
  ) => Promise<boolean>;
  flushCommands: () => Promise<void>;
  /** 保存失败后由用户手动触发重试；队列本身不自动重放。 */
  retrySave: () => void;
  dropPendingForCreatedNodes: (nodeIds: readonly string[]) => string[];
  undo: () => Promise<boolean>;
  redo: () => Promise<boolean>;
  canUndo: () => boolean;
  canRedo: () => boolean;
  isSaving: boolean;
  saveError: Error | null;
  hasPendingCommands: boolean;
  getHistory: () => CommandHistoryEntry[];
  setEnabled: (enabled: boolean) => void;
};

export function useFlowCanvasCommands({
  projectId,
  nodes,
  edges,
  setNodes,
  setEdges,
  requestScope,
}: UseFlowCanvasCommandsParams): UseFlowCanvasCommandsResult {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  const enabledRef = useRef(false);
  const requestScopeRef = useRef(requestScope);
  const setNodesRef = useRef(setNodes);
  const setEdgesRef = useRef(setEdges);
  /* eslint-disable react-hooks/refs -- latest-value refs; queue factory reads .current later */
  nodesRef.current = nodes;
  edgesRef.current = edges;
  requestScopeRef.current = requestScope;
  setNodesRef.current = setNodes;
  setEdgesRef.current = setEdges;

  const [status, setStatus] = useState<FlowCommandQueueStatus>(() => ({
    projectId: projectId === "new" ? null : projectId,
    pendingCount: 0,
    draining: false,
    error: null,
  }));

  const [controller] = useState<FlowCanvasCommandController>(() => {
    const queue = createFlowCommandQueue({
      createBatchId: createBatchUuid,
      projectId: projectId === "new" ? null : projectId,
      submitMutations: (nextProjectId, body) =>
        submitFlowMutations(nextProjectId, body, requestScopeRef.current),
      submitOperations: (nextProjectId, body) =>
        submitFlowOperations(nextProjectId, body, requestScopeRef.current),
      onStatusChange: setStatus,
    });
    return createFlowCanvasCommandController({
      queue,
      getState: () => ({
        nodes: nodesRef.current,
        edges: edgesRef.current,
      }),
      setState: (next) => {
        nodesRef.current = next.nodes;
        edgesRef.current = next.edges;
        setNodesRef.current(next.nodes);
        setEdgesRef.current(next.edges);
      },
      getEnabled: () => enabledRef.current,
    });
  });
  /* eslint-enable react-hooks/refs */

  const dispatchCommand = useCallback(
    (action: CanvasAction, options?: DispatchCommandOptions) => {
      controller.dispatchCommand(action, options);
    },
    [controller],
  );

  const dispatchCommands = useCallback(
    (actions: readonly CanvasAction[], options?: DispatchCommandOptions) => {
      controller.dispatchCommands(actions, options);
    },
    [controller],
  );

  const submitOperation = useCallback(
    async (command: PersistedCanvasCommand) => {
      const ok = await controller.submitOperation(command);
      if (!ok) {
        toast.error(controller.getStatus().saveError?.message || tTools("toast.operationFailed"));
      }
      return ok;
    },
    [controller, tTools],
  );

  const undo = useCallback(async () => {
    if (!controller.canUndo()) return false;
    const ok = await controller.undo();
    if (!ok) {
      toast.error(controller.getStatus().saveError?.message || tTools("toast.undoFailed"));
    }
    return ok;
  }, [controller, tTools]);

  const redo = useCallback(async () => {
    if (!controller.canRedo()) return false;
    const ok = await controller.redo();
    if (!ok) {
      toast.error(controller.getStatus().saveError?.message || tTools("toast.redoFailed"));
    }
    return ok;
  }, [controller, tTools]);

  const hydrateProject = useCallback(
    (nextProjectId: string, nextNodes: Node[], nextEdges: Edge[]) =>
      controller.hydrateProject(nextProjectId, nextNodes, nextEdges),
    [controller],
  );

  const flushCommands = useCallback(
    () => controller.flushCommands(),
    [controller],
  );

  const retrySave = useCallback(() => {
    controller.flushCommands().catch(() => {});
  }, [controller]);

  const dropPendingForCreatedNodes = useCallback(
    (nodeIds: readonly string[]) => controller.dropPendingForCreatedNodes(nodeIds),
    [controller],
  );

  const getHistory = useCallback(
    () => controller.getHistory(),
    [controller],
  );

  const setEnabled = useCallback((next: boolean) => {
    enabledRef.current = next;
  }, []);

  return {
    dispatchCommand,
    dispatchCommands,
    submitOperation,
    hydrateProject,
    flushCommands,
    retrySave,
    dropPendingForCreatedNodes,
    undo,
    redo,
    canUndo: () => controller.canUndo(),
    canRedo: () => controller.canRedo(),
    isSaving: status.draining,
    saveError: status.error,
    hasPendingCommands: status.pendingCount > 0 || status.draining,
    getHistory,
    setEnabled,
  };
}
