/**
 * Flow 边选中 Hook
 * 当节点被选中时，自动选中连接的边
 */
import { useEffect, useMemo } from "react";
import { useReactFlow } from "@xyflow/react";
import type { Node } from "@xyflow/react";

interface UseFlowEdgeSelectionOptions {
  nodes: Node[];
  isDataReady: boolean;
}

export function useFlowEdgeSelection({ nodes, isDataReady }: UseFlowEdgeSelectionOptions) {
  const { getEdges, setEdges } = useReactFlow();
  const selectionKey = useMemo(() => {
    return nodes
      .filter((node) => node.selected)
      .map((node) => node.id)
      .sort()
      .join("|");
  }, [nodes]);

  useEffect(() => {
    if (!isDataReady) return; // 数据恢复完成后再启用

    // 找出所有被选中的节点
    const selectedNodeIds = new Set(selectionKey ? selectionKey.split("|") : []);

    // 使用 useReactFlow 的 getEdges 获取当前所有边（更可靠，获取的是 React Flow 内部的最新状态）
    const currentEdges = getEdges();

    if (selectedNodeIds.size === 0) {
      // 如果没有选中的节点，取消所有边的选中状态
      setEdges(
        currentEdges.map((edge) => ({ ...edge, selected: false }))
      );
      return;
    }

    // 更新边的选中状态：如果边的 source 或 target 是选中节点，则选中该边
    setEdges(
      currentEdges.map((edge) => {
        const isConnectedToSelectedNode =
          selectedNodeIds.has(edge.source) || selectedNodeIds.has(edge.target);
        return {
          ...edge,
          selected: isConnectedToSelectedNode,
        };
      })
    );
  }, [selectionKey, isDataReady, getEdges, setEdges]);
}
