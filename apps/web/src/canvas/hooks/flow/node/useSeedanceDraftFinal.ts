"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { useCanvasGenerateVideo } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import type { NodeType } from "@canvas/lib/flow/constants";
import { loadDetachedResultPrompt } from "@canvas/lib/flow/detachedResultPrompt";
import {
  buildDraftFinalNodeData,
  estimateDraftFinalCents,
  hasExistingFinalNode,
  normalizeSeedanceDraftMedia,
  type SeedanceDraftMedia,
} from "@canvas/lib/flow/seedanceDraft";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import type { MediaObject } from "@canvas/lib/result-parser";
import type { ApiProviderInfo } from "@canvas/types/api";

export type DraftFinalOutputFormat = "mp4" | "mov";

export interface UseSeedanceDraftFinalParams {
  nodeId: string;
  nodeName: string;
  projectId?: string;
  /** 资产上查不到生成时提示词时的兜底 */
  prompt: string;
  providers: ApiProviderInfo[];
  addNodeAfter: (
    nodeId: string,
    nodeType: NodeType,
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  setEdges: (updater: (edges: Edge[]) => Edge[]) => void;
  updateSingleNode: (
    nodeId: string,
    updater: (node: Node) => Node,
  ) => (nodes: Node[]) => Node[];
}

/** 样片节点「生成 1080P 正片」：确认框状态 + 新建正片节点并提交 */
export function useSeedanceDraftFinal({
  nodeId,
  nodeName,
  projectId,
  prompt,
  providers,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
}: UseSeedanceDraftFinalParams) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const [dialogMedia, setDialogMedia] = useState<MediaObject | null>(null);
  const [alreadyGenerated, setAlreadyGenerated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const { getNodes, getEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } = useFlowContext();
  const { mutateAsync: generateVideo } = useCanvasGenerateVideo();
  const { data: pricingRules } = usePricing();

  const dialogMeta: SeedanceDraftMedia | null = useMemo(() => {
    const meta = normalizeSeedanceDraftMedia(dialogMedia?.seedanceDraft);
    return meta?.stage === "draft" ? meta : null;
  }, [dialogMedia]);

  const estimatedCents = useMemo(
    () =>
      dialogMeta
        ? estimateDraftFinalCents(dialogMeta, { providers, pricingRules: pricingRules ?? [] })
        : null,
    [dialogMeta, pricingRules, providers],
  );

  const open = useCallback(
    (media: MediaObject) => {
      if (submitLockRef.current) return;
      const meta = normalizeSeedanceDraftMedia(media.seedanceDraft);
      if (meta?.stage !== "draft") return;
      setAlreadyGenerated(hasExistingFinalNode(getNodes(), getEdges(), nodeId, meta.taskId));
      setDialogMedia(media);
    },
    [getEdges, getNodes, nodeId],
  );

  const close = useCallback(() => {
    if (submitLockRef.current) return;
    setDialogMedia(null);
  }, []);

  const submit = useCallback(
    async (outputFormat: DraftFinalOutputFormat) => {
      if (submitLockRef.current || !dialogMedia || !dialogMeta) return;
      submitLockRef.current = true;
      setSubmitting(true);

      let createdNodeId = "";
      try {
        const generated = await loadDetachedResultPrompt(dialogMedia.assetId, "video");
        const finalPrompt = generated.prompt || prompt;
        const nodeData = buildDraftFinalNodeData({
          sourceNodeId: nodeId,
          sourceNodeName: nodeName,
          prompt: finalPrompt,
          media: dialogMedia,
          finalNameSuffix: t("seedanceDraft.finalNameSuffix"),
        });

        const added = addNodeAfter(nodeId, "videoNode", {
          data: {
            ...nodeData,
            prompt: finalPrompt,
            videoMode: dialogMeta.mode,
            videoResolution: "1080p",
            hasSound: dialogMeta.hasSound,
            outputFormat,
            status: "pending",
          },
        });
        if (!added) {
          toast.error(t("seedanceDraft.final.createFailed"));
          return;
        }
        createdNodeId = added.nodeId;

        const flushed = await flushToolCreatedNodes({
          t: tTools,
          flushCommands,
          dropPendingForCreatedNodes,
          createdNodeIds: [createdNodeId],
          getNodes,
          getEdges,
          setNodes,
          setEdges,
        });
        if (!flushed) return;

        const { taskId } = await generateVideo({
          provider: nodeData.seedanceDraftFinal.providerId,
          draftSourceTaskId: dialogMeta.taskId,
          outputFormat,
          projectId: projectId !== "new" ? projectId : undefined,
          nodeId: createdNodeId,
          prompt: finalPrompt,
        });

        bindGenerationTaskId({
          dispatchCommand,
          nodeId: createdNodeId,
          taskId,
          setNodes,
          updateSingleNode,
        });
        toast.success(t("seedanceDraft.final.created"));
        submitLockRef.current = false;
        setDialogMedia(null);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : t("seedanceDraft.final.createFailed");
        toast.error(message);
        if (createdNodeId) {
          patchToolNodeData({
            dispatchCommand,
            projectId,
            nodeId: createdNodeId,
            data: { status: "failed", error: message },
            setNodes,
            updateSingleNode,
          });
          submitLockRef.current = false;
          setDialogMedia(null);
        }
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
    },
    [
      addNodeAfter,
      dialogMedia,
      dialogMeta,
      dispatchCommand,
      dropPendingForCreatedNodes,
      flushCommands,
      generateVideo,
      getEdges,
      getNodes,
      nodeId,
      nodeName,
      projectId,
      prompt,
      setEdges,
      setNodes,
      t,
      tTools,
      updateSingleNode,
    ],
  );

  return {
    dialogMedia,
    dialogMeta,
    estimatedCents,
    alreadyGenerated,
    open,
    close,
    submitting,
    submit,
  };
}
