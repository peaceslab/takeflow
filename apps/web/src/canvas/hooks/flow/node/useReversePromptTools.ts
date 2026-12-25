"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateReversePrompt } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useReactFlow, type Node } from "@xyflow/react";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
export type ReversePromptToolsParams = {
  nodeId: string;
  projectId?: string;
  imageObjects: Array<{ url: string; assetId?: string }>;
  fitView: (opts: { nodes: Array<{ id: string }>; padding: number; duration: number }) => void;
  addNodeAfter: (
    nodeId: string,
    nodeType: "reversePromptNode",
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nds: Node[]) => Node[]) => void;
  updateSingleNode: (nodeId: string, updater: (node: Node) => Node) => (nds: Node[]) => Node[];
};

export function useReversePromptTools({
  nodeId,
  projectId,
  imageObjects,
  fitView,
  addNodeAfter,
  setNodes,
  updateSingleNode,
}: ReversePromptToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [isReversePromptLoading, setIsReversePromptLoading] = useState(false);
  const [isReversePromptPanelOpen, setIsReversePromptPanelOpen] = useState(false);
  const [chosenProvider, setReversePromptProvider] = useState("");
  /** 同步互斥，避免 loading state 重渲染前连点重复建节点/扣费 */
  const submitLockRef = useRef(false);
  const { providers, isLoading: providersLoading } = useProvidersByType("text");
  const { mutateAsync: generateReversePrompt } = useCanvasGenerateReversePrompt();
  const { getNodes, getEdges, setEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } = useFlowContext();

  const reversePromptProvider = providers.find(item => item.id === chosenProvider)?.id
    ?? providers[0]?.id ?? "";

  const openReversePromptPanel = useCallback(() => {
    if (!imageObjects[0]?.url) {
      toast.error(tTools("toast.reverseNoImage"));
      return;
    }
    setIsReversePromptPanelOpen(true);
  }, [imageObjects, tTools]);

  const closeReversePromptPanel = useCallback(() => {
    setIsReversePromptPanelOpen(false);
  }, []);

  const submitReversePrompt = useCallback(async () => {
    if (submitLockRef.current || isReversePromptLoading) {
      return;
    }

    const firstUrl = imageObjects[0]?.url;
    if (!firstUrl) {
      toast.error(tTools("toast.reverseNoImage"));
      return;
    }
    if (providersLoading) {
      toast.error(tTools("toast.modelLoading"));
      return;
    }
    if (!reversePromptProvider) {
      toast.error(tTools("toast.needModel"));
      return;
    }

    submitLockRef.current = true;
    setIsReversePromptLoading(true);

    const added = addNodeAfter(nodeId, "reversePromptNode", {
      data: {
        name: tTools("names.reverse"),
        provider: reversePromptProvider,
        status: "pending",
        sourceImageUrl: firstUrl,
      },
    });
    if (!added) {
      toast.error(tTools("toast.noNode"));
      submitLockRef.current = false;
      setIsReversePromptLoading(false);
      return;
    }

    const { nodeId: newNodeId } = added;
    const flushed = await flushToolCreatedNodes({
      t: tTools,
      flushCommands,
      dropPendingForCreatedNodes,
      createdNodeIds: [newNodeId],
      getNodes,
      getEdges,
      setNodes,
      setEdges,
    });
    if (!flushed) {
      submitLockRef.current = false;
      setIsReversePromptLoading(false);
      return;
    }
    try {
      const taskId = `local-${crypto.randomUUID()}`;
      bindGenerationTaskId({
        dispatchCommand,
        nodeId: newNodeId,
        taskId,
        extraData: { sourceImageUrl: firstUrl },
        setNodes,
        updateSingleNode,
      });
      await generateReversePrompt({
        imageUrl: firstUrl,
        provider: reversePromptProvider,
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: newNodeId,
        taskId,
      });
      setIsReversePromptPanelOpen(false);
      setTimeout(() => {
        fitView({ nodes: [{ id: newNodeId }], padding: 0.4, duration: 300 });
      }, 100);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : tTools("toast.reverseFailed");
      toast.error(errorMessage);
      patchToolNodeData({
        dispatchCommand,
        projectId,
        nodeId: newNodeId,
        data: { status: "failed", error: errorMessage },
        setNodes,
        updateSingleNode,
      });
    } finally {
      submitLockRef.current = false;
      setIsReversePromptLoading(false);
    }
  }, [
    imageObjects,
    nodeId,
    addNodeAfter,
    setNodes,
    updateSingleNode,
    fitView,
    projectId,
    generateReversePrompt,
    flushCommands,
    dropPendingForCreatedNodes,
    dispatchCommand,
    getNodes,
    getEdges,
    setEdges,
    providersLoading,
    reversePromptProvider,
    isReversePromptLoading,
    tTools,
  ]);

  return {
    isReversePromptLoading,
    isReversePromptPanelOpen,
    reversePromptProvider,
    setReversePromptProvider,
    openReversePromptPanel,
    closeReversePromptPanel,
    submitReversePrompt,
  };
}
