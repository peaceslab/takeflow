"use client";

import { useStore } from "@xyflow/react";

/**
 * 获取当前画布选中节点数量，用于“多选时隐藏单节点工具栏/操作区”。
 */
export function useSelectedNodeCount() {
  return useStore((state) => state.nodes.filter((node) => node.selected).length);
}

