"use client";

import { useEffect, useRef } from "react";
import { useStoreApi } from "@xyflow/react";

/**
 * 画布平移/缩放时关闭挂在节点上的 Select / Popover / Dropdown。
 * 用 transform 三元组做 key，避免无关 store 更新误关。
 */
export function useCloseOverlaysOnViewportMove(onViewportMove: () => void) {
  const store = useStoreApi();
  const onViewportMoveRef = useRef(onViewportMove);

  useEffect(() => {
    onViewportMoveRef.current = onViewportMove;
  }, [onViewportMove]);

  useEffect(() => {
    const readKey = () => {
      const [x, y, z] = store.getState().transform;
      return `${x},${y},${z}`;
    };
    let lastKey = readKey();
    return store.subscribe(() => {
      const key = readKey();
      if (key === lastKey) return;
      lastKey = key;
      onViewportMoveRef.current();
    });
  }, [store]);
}
