import { useEffect } from "react";
import { useStoreApi } from "@xyflow/react";
import { pointToRendererPoint, rendererPointToPoint } from "@xyflow/system";

import {
  getFlowNodeAtPointerFromLookup,
  resolveSnapHandleFromInternal,
} from "@canvas/lib/flow/nodeConnectionSnap";

/**
 * 拖线吸附增强（与 React Flow 原生 connectionRadius 配合）：
 * - 节点外、靠近左右「+」：由 connectionRadius 负责（原生 Handle 吸附）
 * - 鼠标进入节点包围盒内：强制吸附到 in/out
 */
export function useFlowConnectionInNodeSnap(enabled: boolean) {
  const store = useStoreApi();

  useEffect(() => {
    if (!enabled) return;

    let rafId = 0;

    const enhanceConnectionSnap = () => {
      const state = store.getState();
      const { connection, updateConnection, nodeLookup, transform } = state;

      if (!connection.inProgress || !connection.fromHandle || !connection.pointer) {
        return;
      }

      const flowPointer = pointToRendererPoint(
        connection.pointer,
        transform,
        false,
        [1, 1],
      );

      const hitInternal = getFlowNodeAtPointerFromLookup(
        state.nodes,
        nodeLookup,
        flowPointer,
        connection.fromHandle.nodeId,
      );

      // 节点外：不干预，保留原生「+」区域吸附
      if (!hitInternal) return;

      const hitNodeId = hitInternal.internals.userNode.id;
      const expectedHandleId =
        connection.fromHandle.type === "source" ? "in" : "out";
      if (
        connection.isValid &&
        connection.toHandle?.nodeId === hitNodeId &&
        connection.toHandle.id === expectedHandleId
      ) {
        return;
      }

      const snap = resolveSnapHandleFromInternal(
        hitInternal,
        connection.fromHandle.type,
      );
      const toNode = nodeLookup.get(snap.nodeId) ?? null;

      updateConnection({
        ...connection,
        isValid: true,
        to: rendererPointToPoint({ x: snap.x, y: snap.y }, transform),
        toHandle: snap,
        toNode,
        toPosition: snap.position,
      });
    };

    const unsubscribe = store.subscribe(() => {
      if (!store.getState().connection.inProgress) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(enhanceConnectionSnap);
    });

    return () => {
      unsubscribe();
      cancelAnimationFrame(rafId);
    };
  }, [enabled, store]);
}
