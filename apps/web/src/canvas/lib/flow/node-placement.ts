import type { Node, Viewport } from '@xyflow/react';
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from '@canvas/lib/flow/constants';

/** Clearance kept between an incoming block and existing content. */
const OVERLAP_MARGIN = 40;
/** Horizontal gap used when an incoming block is pushed past all existing nodes. */
const RIGHT_SHIFT_GAP = 120;

function nodeWidth(node: Node): number {
  return (
    node.measured?.width ??
    (typeof node.width === 'number' ? node.width : NODE_DEFAULT_WIDTH)
  );
}

function nodeHeight(node: Node): number {
  return (
    node.measured?.height ??
    (typeof node.height === 'number' ? node.height : NODE_DEFAULT_HEIGHT)
  );
}

/**
 * Preferred landing spot is the viewport centre; if the incoming block would overlap
 * any existing top-level node, move it past the right edge of all of them instead of
 * covering older content. Child nodes are ignored — they move with their group.
 *
 * Shared by the My Tasks bulk import and the Agent panel so both place nodes alike.
 */
export function findNonOverlappingAnchor(
  preferred: { x: number; y: number },
  existingNodes: Node[],
  estimatedWidth: number,
  estimatedHeight: number,
): { x: number; y: number } {
  const topLevel = existingNodes.filter((n) => !n.parentId);
  if (topLevel.length === 0) return preferred;

  const overlapsExisting = topLevel.some((n) => {
    const w = nodeWidth(n);
    const h = nodeHeight(n);
    return !(
      preferred.x + estimatedWidth < n.position.x - OVERLAP_MARGIN ||
      preferred.x > n.position.x + w + OVERLAP_MARGIN ||
      preferred.y + estimatedHeight < n.position.y - OVERLAP_MARGIN ||
      preferred.y > n.position.y + h + OVERLAP_MARGIN
    );
  });

  if (!overlapsExisting) return preferred;

  let maxRight = -Infinity;
  let minTop = Infinity;
  for (const n of topLevel) {
    maxRight = Math.max(maxRight, n.position.x + nodeWidth(n));
    minTop = Math.min(minTop, n.position.y);
  }

  return {
    x: maxRight + RIGHT_SHIFT_GAP,
    y: Number.isFinite(minTop) ? minTop : preferred.y,
  };
}

/**
 * Whether a node rect is fully inside the visible canvas area, so callers can pan
 * only when the new node would otherwise be off-screen.
 */
export function isRectVisibleInViewport(
  rect: { x: number; y: number; width: number; height: number },
  viewport: Viewport,
  screen: { width: number; height: number },
): boolean {
  const left = rect.x * viewport.zoom + viewport.x;
  const top = rect.y * viewport.zoom + viewport.y;
  const right = left + rect.width * viewport.zoom;
  const bottom = top + rect.height * viewport.zoom;

  return left >= 0 && top >= 0 && right <= screen.width && bottom <= screen.height;
}
