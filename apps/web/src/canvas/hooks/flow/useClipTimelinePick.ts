"use client";

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import type { Node } from "@xyflow/react";

import {
  canPickNodeForClipTimeline,
  createClipTimelineSegment,
  readClipTimelinePickSource,
  type ClipTimelineSegment,
} from "@canvas/lib/flow/clipTimeline";

type UseClipTimelinePickParams = {
  nodes: Node[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
};

function readSegments(value: unknown): ClipTimelineSegment[] {
  return Array.isArray(value) ? (value as ClipTimelineSegment[]) : [];
}

export function useClipTimelinePick({
  nodes,
  setNodes,
}: UseClipTimelinePickParams) {
  const [pickingTimelineId, setPickingTimelineId] = useState<string | null>(null);
  if (
    pickingTimelineId &&
    !nodes.some((node) => node.id === pickingTimelineId)
  ) {
    setPickingTimelineId(null);
  }

  const startPicking = useCallback((timelineNodeId: string) => {
    setPickingTimelineId(timelineNodeId);
  }, []);

  const stopPicking = useCallback(() => {
    setPickingTimelineId(null);
  }, []);

  const addFromNode = useCallback(
    (sourceNodeId: string) => {
      if (!pickingTimelineId) return;

      setNodes((current) => {
        const source = current.find((node) => node.id === sourceNodeId);
        if (!source || !canPickNodeForClipTimeline(source)) return current;

        const video = readClipTimelinePickSource(source);
        if (!video) return current;

        const segment = createClipTimelineSegment({
          id: crypto.randomUUID(),
          sourceNodeId,
          sourceUrl: video.url,
          sourceDuration: video.duration,
        });

        let changed = false;
        const next = current.map((node) => {
          if (node.id !== pickingTimelineId) return node;
          changed = true;
          return {
            ...node,
            data: {
              ...node.data,
              segments: [...readSegments(node.data?.segments), segment],
            },
          };
        });
        return changed ? next : current;
      });
    },
    [pickingTimelineId, setNodes],
  );

  return { pickingTimelineId, startPicking, stopPicking, addFromNode };
}
