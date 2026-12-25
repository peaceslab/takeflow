import type { Edge, Node } from "@xyflow/react";
import { sanitizeNodeDataForClone } from "@canvas/lib/flow/node-snapshot";

export type ClipboardNode = Pick<
  Node,
  "id" | "type" | "position" | "width" | "height" | "data"
> & {
  parentId?: string;
  absPosition?: { x: number; y: number };
  draggable?: boolean;
  zIndex?: number;
};

export type ClipboardEdge = Pick<
  Edge,
  | "id"
  | "source"
  | "target"
  | "sourceHandle"
  | "targetHandle"
  | "animated"
  | "data"
  | "type"
>;

export type FlowNodeClipboard = {
  projectId?: string;
  nodes: ClipboardNode[];
  edges: ClipboardEdge[];
  predecessorNodes: ClipboardNode[];
  incomingEdges: ClipboardEdge[];
};

export function collectExternalPredecessors(
  selectedIds: ReadonlySet<string>,
  nodes: readonly Node[],
  edges: readonly Edge[],
): { predecessorNodes: Node[]; incomingEdges: Edge[] } {
  const incomingEdges = edges.filter(
    (edge) => selectedIds.has(edge.target) && !selectedIds.has(edge.source),
  );
  const predecessorIds = new Set(incomingEdges.map((edge) => edge.source));
  const predecessorNodes = nodes.filter((node) => predecessorIds.has(node.id));
  return { predecessorNodes, incomingEdges };
}

export function getNodeAbsPosition(node: Node | ClipboardNode): { x: number; y: number } {
  const anyNode = node as (Node | ClipboardNode) & {
    internals?: { positionAbsolute?: { x: number; y: number } };
    positionAbsolute?: { x: number; y: number };
    absPosition?: { x: number; y: number };
  };
  return (
    anyNode.internals?.positionAbsolute ??
    anyNode.positionAbsolute ??
    anyNode.absPosition ??
    anyNode.position ?? { x: 0, y: 0 }
  );
}

export function toClipboardNode(node: Node, _sourceProjectId: string): ClipboardNode {
  return {
    id: node.id,
    type: node.type,
    position: node.position,
    absPosition: getNodeAbsPosition(node),
    width: node.width,
    height: node.height,
    parentId: node.parentId,
    draggable: (node as Node & { draggable?: boolean }).draggable,
    zIndex: (node as Node & { zIndex?: number }).zIndex,
    data: sanitizeNodeDataForClone(node.data),
  };
}

export function toClipboardEdge(edge: Edge): ClipboardEdge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle,
    targetHandle: edge.targetHandle,
    animated: edge.animated,
    data: edge.data,
    type: edge.type,
  };
}

function asClipboardNodeArray(value: unknown): ClipboardNode[] | null {
  return Array.isArray(value) ? (value as ClipboardNode[]) : null;
}

function asClipboardEdgeArray(value: unknown): ClipboardEdge[] | null {
  return Array.isArray(value) ? (value as ClipboardEdge[]) : null;
}

export function parseFlowNodeClipboard(text: string): FlowNodeClipboard | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    const nodes = asClipboardNodeArray(record.nodes);
    const edges = asClipboardEdgeArray(record.edges);
    if (!nodes || !edges) return null;
    return {
      projectId: typeof record.projectId === "string" ? record.projectId : undefined,
      nodes,
      edges,
      predecessorNodes: asClipboardNodeArray(record.predecessorNodes) ?? [],
      incomingEdges: asClipboardEdgeArray(record.incomingEdges) ?? [],
    };
  } catch {
    return null;
  }
}

export type PredecessorSourcePlan = "reuse" | "clone" | "skip";

export function resolvePredecessorSources(params: {
  incomingEdges: readonly ClipboardEdge[];
  predecessorNodes: readonly ClipboardNode[];
  clipboardProjectId: string | undefined;
  currentProjectId: string;
  currentNodeIds: ReadonlySet<string>;
  isEligible: (node: ClipboardNode) => boolean;
}): {
  sourcePlan: Map<string, PredecessorSourcePlan>;
  nodesToClone: ClipboardNode[];
} {
  const snapshotById = new Map(params.predecessorNodes.map((node) => [node.id, node]));
  const sourcePlan = new Map<string, PredecessorSourcePlan>();
  const nodesToClone: ClipboardNode[] = [];

  for (const edge of params.incomingEdges) {
    if (sourcePlan.has(edge.source)) continue;

    const canReuse =
      typeof params.clipboardProjectId === "string" &&
      params.clipboardProjectId.length > 0 &&
      params.clipboardProjectId === params.currentProjectId &&
      params.currentNodeIds.has(edge.source);

    if (canReuse) {
      sourcePlan.set(edge.source, "reuse");
      continue;
    }

    const snapshot = snapshotById.get(edge.source);
    if (!snapshot || !params.isEligible(snapshot)) {
      sourcePlan.set(edge.source, "skip");
      continue;
    }

    sourcePlan.set(edge.source, "clone");
    nodesToClone.push(snapshot);
  }

  return { sourcePlan, nodesToClone };
}

/** 只保留仍会被粘贴的选区目标上的入边，避免为目标已跳过的前置再克隆一份。 */
export function filterIncomingEdgesForPastedTargets(
  incomingEdges: readonly ClipboardEdge[],
  pastedTargetIds: ReadonlySet<string>,
): ClipboardEdge[] {
  return incomingEdges.filter((edge) => pastedTargetIds.has(edge.target));
}

export function remapIncomingEdges(params: {
  incomingEdges: readonly ClipboardEdge[];
  predecessorIdMap: ReadonlyMap<string, string>;
  selectedIdMap: ReadonlyMap<string, string>;
}): ClipboardEdge[] {
  const seen = new Set<string>();
  const remapped: ClipboardEdge[] = [];

  for (const edge of params.incomingEdges) {
    const source = params.predecessorIdMap.get(edge.source);
    const target = params.selectedIdMap.get(edge.target);
    if (!source || !target) continue;
    const key = `${source}|${target}|${edge.sourceHandle ?? "out"}|${edge.targetHandle ?? "in"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    remapped.push({ ...edge, source, target });
  }

  return remapped;
}
