import { useMemo } from "react";
import { useStore } from "@xyflow/react";

type XYFlowTransform = [number, number, number];

export type FlowViewportNode = {
  positionAbsolute?: { x: number; y: number };
  internals?: { positionAbsolute?: { x: number; y: number } };
  measured?: { width?: number; height?: number };
  width?: number;
  height?: number;
  /** 相对父节点的坐标。不能拿来判断是否在屏幕里。 */
  position?: { x: number; y: number };
};

function intersects(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

/** 只用绝对坐标。分组子节点的相对坐标会把屏幕外的素材误判成已经看见。 */
export function isNodeInFlowViewport(
  node: FlowViewportNode | undefined,
  transform: XYFlowTransform,
  viewportWidth: number,
  viewportHeight: number,
  marginPx: number,
): boolean {
  if (!node || viewportWidth <= 0 || viewportHeight <= 0) return false;

  const position = node.internals?.positionAbsolute ?? node.positionAbsolute;
  if (!position) return false;

  const width = node.measured?.width ?? node.width ?? 0;
  const height = node.measured?.height ?? node.height ?? 0;
  if (width <= 0 || height <= 0) return false;

  const [tx, ty, zoom] = transform;
  const safeZoom = zoom || 1;
  const marginFlow = marginPx / safeZoom;
  const viewportRect = {
    left: (0 - tx) / safeZoom - marginFlow,
    right: (viewportWidth - tx) / safeZoom + marginFlow,
    top: (0 - ty) / safeZoom - marginFlow,
    bottom: (viewportHeight - ty) / safeZoom + marginFlow,
  };
  const nodeRect = {
    left: position.x,
    top: position.y,
    right: position.x + width,
    bottom: position.y + height,
  };
  return intersects(viewportRect, nodeRect);
}

export function useNodeInViewport(nodeId: string, marginPx = 200) {
  const { node, transform, viewportWidth, viewportHeight } = useStore((s) => {
    const transform = (s.transform ?? [0, 0, 1]) as XYFlowTransform;
    const viewportWidth = (s.width ?? 0) as number;
    const viewportHeight = (s.height ?? 0) as number;
    const node = s.nodeLookup?.get(nodeId) as FlowViewportNode | undefined;

    return { node, transform, viewportWidth, viewportHeight };
  });

  return useMemo(
    () => isNodeInFlowViewport(node, transform, viewportWidth, viewportHeight, marginPx),
    [node, transform, viewportWidth, viewportHeight, marginPx],
  );
}

