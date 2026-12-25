"use client";

import { useLayoutEffect } from "react";
import { useStore } from "@xyflow/react";

/** 把当前缩放写到画布根元素的 --flow-zoom，供节点标题等需要保持屏幕尺寸的元素反向缩放。 */
export function FlowZoomVar() {
  const zoom = useStore((state) => state.transform[2]);
  const domNode = useStore((state) => state.domNode);

  useLayoutEffect(() => {
    domNode?.style.setProperty("--flow-zoom", String(zoom));
  }, [domNode, zoom]);

  return null;
}
