"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools, canvasKnown } from "@canvas/lib/flow/canvasToolsI18n";

import { useCallback, useEffect, useMemo } from "react";
import { useReactFlow, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useCanvasGenerateImage } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import {
  buildMultiAnglePrompt,
  clampMultiAngle,
  closestImageRatio,
  MULTI_ANGLE_DEFAULTS,
  type MultiAngleState,
} from "@canvas/lib/flow/multiAngleParams";
import {
  bindGenerationTaskId,
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import { getLastNodeConfig } from "@canvas/lib/flow/nodeConfigDefaults";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useFlowMultiAngleInteractionStore } from "@canvas/stores/flowMultiAngleInteractionStore";
import { IMAGE_RATIOS, specForModel, type ImageQuality, type ImageRatio, type ImageResolution } from "@/lib/image-models";
import { modelOptions } from "@/lib/model-catalog";
import { hydrateChannelSettings, loadChannelSettings } from "@/lib/settings-store";

export function useMultiAngleTools(params: {
  nodeId: string;
  projectId?: string;
  imageObjects: Array<{ url: string; assetId?: string }>;
  imageWidth: number;
  imageHeight: number;
  /** 原图节点上已选的图片模型。没有时用最近一次图片生成，再回退到第一个已启用模型。 */
  provider?: string;
  aspectRatio?: string;
  resolution?: string;
  quality?: string;
  addNodeAfter: (
    nodeId: string,
    nodeType: "processedImageNode",
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  setNodes: (updater: (nds: Node[]) => Node[]) => void;
  updateSingleNode: (
    nodeId: string,
    updater: (node: Node) => Node,
  ) => (nds: Node[]) => Node[];
}): {
  isMultiAngleMode: boolean;
  isSubmitting: boolean;
  state: MultiAngleState;
  generateDisabled: boolean;
  open: () => void;
  close: () => void;
  setState: (state: MultiAngleState) => void;
  reset: () => void;
  submit: () => Promise<void>;
} {
  const {
    nodeId,
    projectId,
    imageObjects,
    imageWidth,
    imageHeight,
    provider,
    aspectRatio,
    resolution,
    quality,
    addNodeAfter,
    setNodes,
    updateSingleNode,
  } = params;

  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { mutateAsync: generateImage } = useCanvasGenerateImage();
  const { getNodes, getEdges, setEdges } = useReactFlow();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand } =
    useFlowContext();

  const activeNodeId = useFlowMultiAngleInteractionStore((s) => s.activeNodeId);
  const storedState = useFlowMultiAngleInteractionStore((s) => s.state);
  const submittingNodeId = useFlowMultiAngleInteractionStore(
    (s) => s.submittingNodeId,
  );
  const acquire = useFlowMultiAngleInteractionStore((s) => s.acquire);
  const release = useFlowMultiAngleInteractionStore((s) => s.release);
  const setStoredState = useFlowMultiAngleInteractionStore((s) => s.setState);
  const resetStored = useFlowMultiAngleInteractionStore((s) => s.reset);
  const beginSubmit = useFlowMultiAngleInteractionStore((s) => s.beginSubmit);
  const endSubmit = useFlowMultiAngleInteractionStore((s) => s.endSubmit);

  const isMultiAngleMode = activeNodeId === nodeId;
  const isSubmitting = submittingNodeId === nodeId;
  const state = isMultiAngleMode ? storedState : MULTI_ANGLE_DEFAULTS;

  const close = useCallback(() => {
    release(nodeId);
  }, [nodeId, release]);

  const open = useCallback(() => {
    acquire(nodeId);
  }, [acquire, nodeId]);

  const setState = useCallback(
    (next: MultiAngleState) => {
      setStoredState(clampMultiAngle(next));
    },
    [setStoredState],
  );

  const reset = useCallback(() => {
    resetStored();
  }, [resetStored]);

  useEffect(() => {
    if (!isMultiAngleMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, isMultiAngleMode]);

  const submit = useCallback(async () => {
    if (isSubmitting) return;

    const firstUrl = imageObjects[0]?.url;
    if (!firstUrl) {
      toast.error(tTools("toast.reverseNoImage"));
      return;
    }

    if (!beginSubmit(nodeId)) return;

    const stillCurrent = () =>
      useFlowMultiAngleInteractionStore.getState().isSubmitCurrent(nodeId);

    try {
      const angleState = useFlowMultiAngleInteractionStore.getState().state;
      if (!stillCurrent()) return;

      await hydrateChannelSettings();
      const options = modelOptions(loadChannelSettings(), "image");
      const remembered = getLastNodeConfig("imageNode")?.provider;
      const selected = [provider, remembered, options[0]?.value].find(
        (value) => value && options.some((option) => option.value === value),
      );
      const option = options.find((item) => item.value === selected);
      if (!option) {
        toast.error(tTools("toast.multiAngleNoModel"));
        return;
      }

      const spec = specForModel(option.model.id);
      const ratio = await resolveAspect({
        preferred: aspectRatio,
        fallback: getLastNodeConfig("imageNode")?.aspectRatio,
        width: imageWidth,
        height: imageHeight,
        imageUrl: firstUrl,
      });
      const nextResolution = pickResolution(
        spec.resolutions,
        resolution,
        getLastNodeConfig("imageNode")?.resolution,
      );
      const nextQuality = pickQuality(spec.qualities, quality);

      const added = addNodeAfter(nodeId, "processedImageNode", {
        data: { name: tTools("names.multiAngle"), status: "pending" },
      });
      if (!added) {
        toast.error(tTools("toast.noNode"));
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
      if (!flushed) return;

      try {
        const firstAssetId = imageObjects[0]?.assetId;
        const { taskId } = await generateImage({
          provider: option.value,
          mode: "image-to-image",
          prompt: buildMultiAnglePrompt(angleState),
          inputImages: [firstUrl],
          inputAssetIds: firstAssetId ? [firstAssetId] : undefined,
          aspectRatio: ratio,
          resolution: nextResolution,
          imageCount: 1,
          quality: nextQuality,
          projectId: projectId !== "new" ? projectId : undefined,
          nodeId: newNodeId,
        });

        bindGenerationTaskId({
          dispatchCommand,
          nodeId: newNodeId,
          taskId,
          setNodes,
          updateSingleNode,
        });

        toast.success(tTools("toast.multiAngleCreated"));
        if (stillCurrent()) close();
      } catch (genError) {
        const errorMessage = canvasKnown(
          tTools,
          genError instanceof Error && genError.message
            ? genError.message
            : "创建多角度任务失败",
          [["创建多角度任务失败", "toast.multiAngleCreateFailed"]],
        );
        toast.error(errorMessage);
        patchToolNodeData({
          dispatchCommand,
          projectId,
          nodeId: newNodeId,
          data: { status: "failed", error: errorMessage },
          setNodes,
          updateSingleNode,
        });
      }
    } finally {
      endSubmit(nodeId);
    }
  }, [
    addNodeAfter,
    aspectRatio,
    beginSubmit,
    close,
    dispatchCommand,
    dropPendingForCreatedNodes,
    endSubmit,
    flushCommands,
    generateImage,
    getEdges,
    getNodes,
    imageHeight,
    imageObjects,
    imageWidth,
    isSubmitting,
    nodeId,
    projectId,
    provider,
    quality,
    resolution,
    setEdges,
    setNodes,
    tTools,
    updateSingleNode,
  ]);

  return {
    isMultiAngleMode,
    isSubmitting,
    state,
    generateDisabled: isSubmitting,
    open,
    close,
    setState,
    reset,
    submit,
  };
}

function isImageRatio(value: string | undefined): value is ImageRatio {
  return Boolean(value && (IMAGE_RATIOS as readonly string[]).includes(value));
}

function isImageResolution(value: string | undefined): value is ImageResolution {
  return value === "1K" || value === "2K" || value === "4K";
}

function pickResolution(
  allowed: ImageResolution[],
  preferred: string | undefined,
  fallback: string | undefined,
): ImageResolution {
  if (isImageResolution(preferred) && allowed.includes(preferred)) return preferred;
  if (isImageResolution(fallback) && allowed.includes(fallback)) return fallback;
  if (allowed.includes("2K")) return "2K";
  return allowed[0] || "1K";
}

function pickQuality(
  allowed: ImageQuality[],
  preferred: string | undefined,
): ImageQuality | undefined {
  if (!allowed.length) return undefined;
  if (preferred && (allowed as readonly string[]).includes(preferred)) {
    return preferred as ImageQuality;
  }
  return undefined;
}

async function resolveAspect(input: {
  preferred?: string;
  fallback?: string;
  width: number;
  height: number;
  imageUrl: string;
}): Promise<ImageRatio> {
  if (isImageRatio(input.preferred)) return input.preferred;
  if (isImageRatio(input.fallback)) return input.fallback;
  const known = input.width > 0 && input.height > 0 ? input : await measureImage(input.imageUrl);
  if (known.width > 0 && known.height > 0) return closestImageRatio(known.width, known.height);
  return "1:1";
}

function measureImage(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = url;
  });
}
