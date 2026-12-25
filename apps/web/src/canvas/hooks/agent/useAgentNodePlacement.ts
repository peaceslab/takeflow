"use client";

import { useCallback, useMemo, useRef } from "react";
import type { Node, Viewport } from "@xyflow/react";
import { calculateCanvasCenter } from "@canvas/lib/flow/utils";
import {
  findNonOverlappingAnchor,
  isRectVisibleInViewport,
} from "@canvas/lib/flow/node-placement";
import {
  NODE_DEFAULT_HEIGHT,
  NODE_DEFAULT_WIDTH,
} from "@canvas/lib/flow/constants";

/** Fallback landing spot when the viewport is unavailable (mirrors the legacy constant). */
const FALLBACK_ANCHOR = { x: 160, y: 160 };

export type AgentNodePlacement = {
  /**
   * Anchor for the next Agent node, using the same rule as the My Tasks import:
   * viewport centre, pushed past all existing nodes when it would overlap.
   */
  nextPosition: (size?: { width?: number; height?: number }) => {
    x: number;
    y: number;
  };
  /** Pan to a freshly placed node only when it is not fully on screen. */
  revealIfOffscreen: (
    position: { x: number; y: number },
    size?: { width?: number; height?: number },
  ) => void;
};

/**
 * Placement for both Agent canvas entry points (the "加入画布" button and the
 * create_node Action). A batch can create several nodes before React flushes
 * `setNodes`, so freshly placed nodes are tracked here until `getNodes` reports
 * them — otherwise every node in the batch would resolve to the same anchor.
 */
export function useAgentNodePlacement(params: {
  getNodes: () => Node[];
  getViewport?: () => Viewport;
  fitView?: (options?: {
    nodes?: Array<{ id: string }>;
    padding?: number;
    duration?: number;
    maxZoom?: number;
  }) => void;
}): AgentNodePlacement {
  const { getNodes, getViewport, fitView } = params;
  const pendingRef = useRef<Node[]>([]);

  const knownNodes = useCallback((): Node[] => {
    const committed = getNodes();
    // A reservation retires once a real node occupies the slot it was holding.
    pendingRef.current = pendingRef.current.filter(
      (p) =>
        !committed.some(
          (n) => n.position.x === p.position.x && n.position.y === p.position.y,
        ),
    );
    return [...committed, ...pendingRef.current];
  }, [getNodes]);

  const nextPosition = useCallback<AgentNodePlacement["nextPosition"]>(
    (size) => {
      const width = size?.width ?? NODE_DEFAULT_WIDTH;
      const height = size?.height ?? NODE_DEFAULT_HEIGHT;
      const preferred = getViewport
        ? calculateCanvasCenter(getViewport())
        : FALLBACK_ANCHOR;
      const anchor = findNonOverlappingAnchor(
        preferred,
        knownNodes(),
        width,
        height,
      );
      // Reserve the slot so the next call in the same batch does not reuse it.
      pendingRef.current.push({
        id: `agent-placement-reservation-${pendingRef.current.length}`,
        position: anchor,
        data: {},
        width,
        height,
        measured: { width, height },
      } as Node);
      return anchor;
    },
    [getViewport, knownNodes],
  );

  const revealIfOffscreen = useCallback<AgentNodePlacement["revealIfOffscreen"]>(
    (position, size) => {
      if (!getViewport || !fitView) return;
      const width = size?.width ?? NODE_DEFAULT_WIDTH;
      const height = size?.height ?? NODE_DEFAULT_HEIGHT;
      const visible = isRectVisibleInViewport(
        { x: position.x, y: position.y, width, height },
        getViewport(),
        { width: window.innerWidth, height: window.innerHeight },
      );
      if (visible) return;
      requestAnimationFrame(() => {
        fitView({ padding: 0.2, duration: 320, maxZoom: 1.25 });
      });
    },
    [getViewport, fitView],
  );

  // Stable identity: consumers memoise on this object.
  return useMemo(
    () => ({ nextPosition, revealIfOffscreen }),
    [nextPosition, revealIfOffscreen],
  );
}
