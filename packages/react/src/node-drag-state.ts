/**
 * React Flow 的 getNodesInside 会把 dragging:true 的节点永远算进框选结果。
 * 松手后的 setNodes / patch_node 若原样带回这个标记，点空白取消后再框选就会失效。
 */
export function clearNodeDragging<T extends { dragging?: boolean }>(
  node: T,
): T {
  if (!node.dragging) return node;
  return { ...node, dragging: false };
}

export function clearNodesDragging<T extends { dragging?: boolean }>(
  nodes: T[],
): T[] {
  let changed = false;
  const next = nodes.map((node) => {
    const cleared = clearNodeDragging(node);
    if (cleared !== node) changed = true;
    return cleared;
  });
  return changed ? next : nodes;
}
