"use client";

import { useFlowConnectionInNodeSnap } from "@canvas/hooks/flow/useFlowConnectionInNodeSnap";

/** 挂载于 ReactFlow 内部，增强拖线进入节点时的吸附（无 UI） */
export function FlowConnectionInNodeSnap({ enabled }: { enabled: boolean }) {
  useFlowConnectionInNodeSnap(enabled);
  return null;
}
