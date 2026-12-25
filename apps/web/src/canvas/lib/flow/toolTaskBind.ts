import type { Edge, Node } from "@xyflow/react";
import type { CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { flushCreatedNodesBeforeTask } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import {
  dispatchNodeDataPatch,
  toApplyServerSync,
} from "@canvas/lib/flow/toCanvasCommands";

type SetNodes = (updater: (nodes: Node[]) => Node[]) => void;
type SetEdges = (updater: (edges: Edge[]) => Edge[]) => void;
type UpdateSingleNode = (
  nodeId: string,
  updater: (node: Node) => Node,
) => (nds: Node[]) => Node[];

export async function flushToolCreatedNodes(params: {
  flushCommands?: () => Promise<void>;
  createdNodeIds: string[];
  getNodes?: () => Node[];
  getEdges?: () => Edge[];
  setNodes: SetNodes;
  setEdges?: SetEdges;
  saveError?: Error | null;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  t?: CanvasToolsT;
}): Promise<boolean> {
  return flushCreatedNodesBeforeTask({
    flushCommands: params.flushCommands,
    createdNodeIds: params.createdNodeIds,
    getNodes: params.getNodes ?? (() => []),
    getEdges: params.getEdges ?? (() => []),
    setNodes: params.setNodes,
    setEdges: params.setEdges ?? ((updater) => {
      updater([]);
    }),
    saveError: params.saveError,
    dropPendingForCreatedNodes: params.dropPendingForCreatedNodes,
    t: params.t,
  });
}

export function bindGenerationTaskId(params: {
  dispatchCommand?: (action: CanvasAction) => void;
  nodeId: string;
  taskId: string;
  extraData?: Record<string, unknown>;
  setNodes: SetNodes;
  updateSingleNode?: UpdateSingleNode;
}): void {
  const data = {
    task_id: params.taskId,
    status: "pending",
    ...(params.extraData ?? {}),
  };
  if (params.dispatchCommand) {
    params.dispatchCommand(toApplyServerSync(params.nodeId, data));
    return;
  }
  if (params.updateSingleNode) {
    params.setNodes(
      params.updateSingleNode(params.nodeId, (node) => ({
        ...node,
        data: { ...node.data, ...data },
      })),
    );
  }
}

export function patchToolNodeData(params: {
  dispatchCommand?: (action: CanvasAction) => void;
  projectId?: string;
  nodeId: string;
  data: Record<string, unknown>;
  setNodes: SetNodes;
  updateSingleNode?: UpdateSingleNode;
}): void {
  if (params.dispatchCommand && params.projectId) {
    dispatchNodeDataPatch(
      params.dispatchCommand,
      params.projectId,
      params.nodeId,
      params.data,
    );
    return;
  }
  if (params.updateSingleNode) {
    params.setNodes(
      params.updateSingleNode(params.nodeId, (node) => ({
        ...node,
        data: { ...node.data, ...params.data },
      })),
    );
  }
}
