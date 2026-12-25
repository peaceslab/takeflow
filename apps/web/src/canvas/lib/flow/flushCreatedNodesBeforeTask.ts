import { toast } from "sonner";
import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import type { Edge, Node } from "@xyflow/react";
import { excludeNodeFromFlowGraph } from "@canvas/lib/flow/subtitleErase";

type SetNodes = (updater: (nodes: Node[]) => Node[]) => void;
type SetEdges = (updater: (edges: Edge[]) => Edge[]) => void;

export async function flushCreatedNodesBeforeTask(params: {
  flushCommands?: () => Promise<void>;
  createdNodeIds: string[];
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: SetNodes;
  setEdges: SetEdges;
  saveError?: Error | null;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  t?: CanvasToolsT;
}): Promise<boolean> {
  const {
    flushCommands,
    createdNodeIds,
    getNodes,
    getEdges,
    setNodes,
    setEdges,
    saveError,
    dropPendingForCreatedNodes,
  } = params;

  const rollbackLocal = () => {
    let nodes = getNodes();
    let edges = getEdges();
    for (const nodeId of createdNodeIds) {
      const rolled = excludeNodeFromFlowGraph(nodes, edges, nodeId);
      nodes = rolled.nodes;
      edges = rolled.edges;
    }
    setNodes(() => nodes);
    setEdges(() => edges);
  };

  const rollbackUnappliedCreates = () => {
    rollbackLocal();
    dropPendingForCreatedNodes?.(createdNodeIds);
  };

  if (!flushCommands) {
    toast.error(saveError?.message || canvasText(params.t, "toast.saveFailed", "保存失败"));
    rollbackUnappliedCreates();
    return false;
  }

  try {
    await flushCommands();
    return true;
  } catch (error) {
    const message =
      saveError?.message ||
      (error instanceof Error ? error.message : canvasText(params.t, "toast.saveFailed", "保存失败"));
    toast.error(message);
    /*
     * 一次 flush 内可能提交多个 batch：Create 所在 batch 成功、后续 batch 失败时，
     * 共享的 flush promise 同样 reject。此时节点已在服务端落库，删本地会留下幽灵节点。
     *
     * 先丢队列再看结果：真的丢掉了才说明 Create 还没发出去，可以安全回滚本地。
     * 调用方没接队列（drop 回调缺失）时无从判断，保持旧的回滚行为。
     */
    const dropped = dropPendingForCreatedNodes?.(createdNodeIds);
    if (dropped == null || dropped.length > 0) {
      rollbackLocal();
    } else if (createdNodeIds.length > 0) {
      // Create 已落库，本地节点还在。标失败，避免下游一直停在生成中。
      const remaining = new Set(createdNodeIds);
      setNodes((nodes) =>
        nodes.map((node) =>
          remaining.has(node.id)
            ? {
                ...node,
                data: {
                  ...node.data,
                  status: "failed",
                  error: message,
                },
              }
            : node,
        ),
      );
    }
    return false;
  }
}

/** 已有节点绑 generation task 前必须 flush；缺 flush 视为失败，不回滚已有节点。 */
export async function requireFlushBeforeBind(
  flushCommands?: () => Promise<void>,
  saveError?: Error | null,
): Promise<boolean> {
  return flushCreatedNodesBeforeTask({
    flushCommands,
    createdNodeIds: [],
    getNodes: () => [],
    getEdges: () => [],
    setNodes: () => {},
    setEdges: () => {},
    saveError,
  });
}
