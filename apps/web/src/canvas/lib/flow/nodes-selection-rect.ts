import type { Node } from "@xyflow/react";
import { getEffectiveSelectedNodes } from "@canvas/lib/flow/grouping";

/**
 * 多选工具栏与 React Flow 透明框选框（nodesSelectionActive）的开关应对齐。
 * 工具栏用 getEffectiveSelectedNodes：分组与其子节点互斥，只算分组。
 * 框选拖拽中（userSelectionActive）不抢 React Flow 的临时选区层。
 */
export function countEffectiveSelectedNodes(nodes: readonly Node[]): number {
  return getEffectiveSelectedNodes(nodes.filter((node) => node.selected)).length;
}

export function resolveNodesSelectionActive(options: {
  effectiveSelectedCount: number;
  userSelectionActive: boolean;
}): boolean {
  if (options.userSelectionActive) return false;
  return options.effectiveSelectedCount >= 2;
}

export type NodesSelectionRectApply = "now" | "after-flush" | "skip";

/**
 * 关闭必须同步：框选拖拽中不能让 wrap rect 抢走指针。
 * 打开要等选中态 flush：点空白取消时 store 已把 nodesSelectionActive 关掉，
 * 但 React nodes 还是旧的 selected，立刻写回 true 会把透明框选层抢回来。
 */
export function resolveNodesSelectionRectWrite(options: {
  effectiveSelectedCount: number;
  userSelectionActive: boolean;
  nodesSelectionActive: boolean;
}): { nextActive: boolean; apply: NodesSelectionRectApply } {
  const nextActive = resolveNodesSelectionActive(options);
  if (nextActive === options.nodesSelectionActive) {
    return { nextActive, apply: "skip" };
  }
  return { nextActive, apply: nextActive ? "after-flush" : "now" };
}
