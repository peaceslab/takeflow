"use client";

import type { ReactNode } from "react";
import { useNodeInViewport } from "@canvas/hooks/flow/useNodeInViewport";

/** 节点还没进画面时不挂图片、视频和额外结果，避免一打开就把素材放进页面。 */
export function ViewportMediaGate({
  nodeId,
  selected = false,
  children,
}: {
  nodeId: string;
  selected?: boolean;
  children: ReactNode;
}) {
  const visible = useNodeInViewport(nodeId, selected ? 240 : 0);
  if (!visible) return null;
  return children;
}
