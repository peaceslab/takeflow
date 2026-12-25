"use client";

import { useCallback, useEffect } from "react";
import type { Edge, Node } from "@xyflow/react";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import type { NodeType } from "@canvas/lib/flow/constants";
import {
  useAudioClipTools,
  type AudioClipAudioObject,
} from "@canvas/hooks/flow/node/useAudioClipTools";
import { useAudioAdjustTools } from "@canvas/hooks/flow/node/useAudioAdjustTools";

export function useAudioNodeTools(params: {
  nodeId: string;
  projectId?: string;
  selected: boolean;
  audioObjects: AudioClipAudioObject[];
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
}) {
  const clip = useAudioClipTools(params);
  const adjust = useAudioAdjustTools(params);
  const isToolMode = clip.isAudioClipMode || adjust.isAudioAdjustMode;

  const closeTools = useCallback(() => {
    if (clip.isAudioClipMode) clip.close();
    if (adjust.isAudioAdjustMode) adjust.close();
  }, [adjust, clip]);

  const openClip = useCallback(() => {
    if (adjust.isAudioAdjustMode) adjust.close();
    clip.open();
  }, [adjust, clip]);

  const openAdjust = useCallback(() => {
    if (clip.isAudioClipMode) clip.close();
    adjust.open();
  }, [adjust, clip]);

  useEffect(() => {
    if (params.selected) return;
    closeTools();
  }, [closeTools, params.selected]);

  useEffect(() => {
    if (!isToolMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (clip.isSubmitting || adjust.isSubmitting) return;
      event.preventDefault();
      event.stopPropagation();
      closeTools();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [adjust.isSubmitting, clip.isSubmitting, closeTools, isToolMode]);

  return {
    clip,
    adjust,
    isToolMode,
    openClip,
    openAdjust,
    closeTools,
  };
}
