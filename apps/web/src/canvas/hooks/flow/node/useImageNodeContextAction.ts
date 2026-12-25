"use client";

import { useLayoutEffect, useEffect, useRef } from "react";
import {
  IMAGE_NODE_CONTEXT_ACTION_EVENT,
  type ImageNodeContextAction,
} from "@canvas/lib/flow/imageNodeContextAction";

export function useImageNodeContextAction(
  nodeId: string,
  enabled: boolean,
  onAction: (action: ImageNodeContextAction) => void,
) {
  const onActionRef = useRef(onAction);
  useLayoutEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    if (!enabled) return;
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string; action?: ImageNodeContextAction }>)
        .detail;
      if (detail?.nodeId !== nodeId) return;
      if (detail.action !== "setCover" && detail.action !== "createAsset") return;
      onActionRef.current(detail.action);
    };
    window.addEventListener(IMAGE_NODE_CONTEXT_ACTION_EVENT, handle);
    return () => window.removeEventListener(IMAGE_NODE_CONTEXT_ACTION_EVENT, handle);
  }, [enabled, nodeId]);
}
