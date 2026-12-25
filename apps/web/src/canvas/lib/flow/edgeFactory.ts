/**
 * Flow 边工厂
 *
 * 统一创建画布连线，使用自定义 edge id 和 DEFAULT_EDGE_OPTIONS（动画、样式等），
 * 供两节点+一边、Handle 菜单连线等场景复用，避免重复手写边结构。
 */
import type { Edge } from "@xyflow/react";
import { generateEdgeId } from "@canvas/lib/id";
import { DEFAULT_EDGE_OPTIONS } from "@canvas/lib/flow/constants";

/**
 * 创建标准 Flow 边
 *
 * @param sourceId 源节点 ID
 * @param targetId 目标节点 ID
 * @param options 可选的边属性覆盖（如 style、selected 等）
 * @returns 符合 React Flow 的 Edge 对象，可直接加入 setEdges
 */
export function createFlowEdge(
  sourceId: string,
  targetId: string,
  options?: Partial<Edge>,
): Edge {
  return {
    id: generateEdgeId(),
    source: sourceId,
    target: targetId,
    // 当前节点统一使用右侧 out 作为输出、左侧 in 作为输入，避免边端点回退到节点中心导致错位
    sourceHandle: 'out',
    targetHandle: 'in',
    ...DEFAULT_EDGE_OPTIONS,
    ...options,
  };
}
