/**
 * 工作流模板 snapshot → 画布节点/边（纯函数：校验、id 重映射、锚点平移）
 *
 * 调用方必须对返回的 nodes/edges dispatch create_node / create_edge，
 * 不得 setNodes 后指望队列从画布 diff。
 */

import type { Edge, Node } from "@xyflow/react";
import { generateNodeId } from "@canvas/lib/id";
import { createFlowEdge } from "@canvas/lib/flow/edgeFactory";
import { sanitizeNodeData } from "@canvas/lib/flow/node-snapshot";
import { remapPredecessorNodeOrderFields } from "@canvas/lib/predecessor.utils";

const ALLOWED_NODE_TYPES = new Set<string>([
  "textNode",
  "imageNode",
  "videoNode",
  "audioNode",
  "uploadNode",
  "processedImageNode",
  "processedVideoNode",
  "processedAudioNode",
  "groupNode",
]);

export type InsertWorkflowSnippetOk = {
  ok: true;
  nodes: Node[];
  edges: Edge[];
  newNodeIds: string[];
};

export type InsertWorkflowSnippetErr = {
  ok: false;
  error: string;
};

export type InsertWorkflowSnippetResult =
  | InsertWorkflowSnippetOk
  | InsertWorkflowSnippetErr;

type ParsedSnapshotNode = {
  id: string;
  type: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  parentId?: string;
  draggable?: boolean;
  zIndex?: number;
  data: Record<string, unknown>;
};

function parsePosition(raw: unknown): { x: number; y: number } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const x = o.x;
  const y = o.y;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return { x, y };
}

/** 插入模板专用：新画布节点不应继承源模板上的工作流关联（仅本链路使用，勿并入全局 sanitizeNodeData） */
function stripLinkedSnippetFieldsForInsert(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const d = { ...data };
  delete d.linkedSnippetId;
  delete d.linkedSnippetVersion;
  delete d.linkedSnippetName;
  return d;
}

function normalizeParentId(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string" && value.trim() === "") return undefined;
  if (typeof value === "string") return value;
  return undefined;
}

function parseSnapshotNodes(raw: unknown): ParsedSnapshotNode[] | string {
  if (!Array.isArray(raw)) return "snapshot.nodes 必须为数组";
  if (raw.length < 1) return "snapshot 至少包含 1 个节点";

  const out: ParsedSnapshotNode[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return `snapshot.nodes[${i}] 格式非法`;
    }
    const n = item as Record<string, unknown>;
    const id = n.id;
    const type = n.type;
    if (typeof id !== "string" || !id.length) {
      return `snapshot.nodes[${i}] 缺少有效 id`;
    }
    if (seenIds.has(id)) return `节点 id 重复：${id}`;
    seenIds.add(id);
    if (typeof type !== "string" || !type.length) {
      return `snapshot.nodes[${i}] 缺少 type`;
    }
    if (!ALLOWED_NODE_TYPES.has(type)) {
      return `不支持的节点类型：${type}`;
    }
    const position = parsePosition(n.position);
    if (!position) {
      return `snapshot.nodes[${i}] 的 position 非法`;
    }
    const parentId = normalizeParentId(n.parentId);
    const data =
      n.data && typeof n.data === "object" && !Array.isArray(n.data)
        ? (n.data as Record<string, unknown>)
        : {};
    const width = n.width;
    const height = n.height;
    out.push({
      id,
      type,
      position,
      parentId,
      data,
      draggable: typeof n.draggable === "boolean" ? n.draggable : undefined,
      zIndex: typeof n.zIndex === "number" ? n.zIndex : undefined,
      width: typeof width === "number" ? width : undefined,
      height: typeof height === "number" ? height : undefined,
    });
  }

  const idSet = new Set(out.map((n) => n.id));
  for (const n of out) {
    if (n.parentId && !idSet.has(n.parentId)) {
      return `节点 ${n.id} 的 parentId 不在快照节点集合内`;
    }
  }

  return out;
}

function parseSnapshotEdges(
  raw: unknown,
  nodeIds: Set<string>,
): Array<{
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  animated?: boolean;
  data?: Record<string, unknown>;
  type?: string;
}> | string {
  if (!Array.isArray(raw)) return "snapshot.edges 必须为数组";
  const out: Array<{
    source: string;
    target: string;
    sourceHandle?: string;
    targetHandle?: string;
    animated?: boolean;
    data?: Record<string, unknown>;
    type?: string;
  }> = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return `snapshot.edges[${i}] 格式非法`;
    }
    const e = item as Record<string, unknown>;
    const source = e.source;
    const target = e.target;
    if (typeof source !== "string" || typeof target !== "string") {
      return `snapshot.edges[${i}] 缺少 source/target`;
    }
    if (!nodeIds.has(source) || !nodeIds.has(target)) {
      return "边的 source/target 必须属于 snapshot 节点集合";
    }
    const data =
      e.data && typeof e.data === "object" && !Array.isArray(e.data)
        ? (e.data as Record<string, unknown>)
        : undefined;
    out.push({
      source,
      target,
      sourceHandle: typeof e.sourceHandle === "string" ? e.sourceHandle : undefined,
      targetHandle: typeof e.targetHandle === "string" ? e.targetHandle : undefined,
      animated: typeof e.animated === "boolean" ? e.animated : undefined,
      data,
      type: typeof e.type === "string" ? e.type : undefined,
    });
  }
  return out;
}

/**
 * 将工作流 snapshot 转为可追加到画布的节点与边（新 id、锚点平移、父子顺序与复制粘贴一致）
 */
export function buildNodesAndEdgesFromWorkflowSnapshot(
  snapshot: unknown,
  insertAnchorFlow: { x: number; y: number },
): InsertWorkflowSnippetResult {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return { ok: false, error: "snapshot 格式非法" };
  }
  const s = snapshot as Record<string, unknown>;
  const nodesParsed = parseSnapshotNodes(s.nodes);
  if (typeof nodesParsed === "string") {
    return { ok: false, error: nodesParsed };
  }

  const idSet = new Set(nodesParsed.map((n) => n.id));
  const edgesParsed = parseSnapshotEdges(s.edges ?? [], idSet);
  if (typeof edgesParsed === "string") {
    return { ok: false, error: edgesParsed };
  }

  const idMap = new Map<string, string>();
  for (const n of nodesParsed) {
    idMap.set(n.id, generateNodeId());
  }

  const copiedOldIdSet = idSet;

  const groupOldNodes = nodesParsed.filter((n) => n.type === "groupNode");
  const childOldNodes = nodesParsed.filter(
    (n) =>
      n.type !== "groupNode" &&
      !!n.parentId &&
      copiedOldIdSet.has(n.parentId),
  );
  const standaloneOldNodes = nodesParsed.filter(
    (n) =>
      n.type !== "groupNode" &&
      (!n.parentId || !copiedOldIdSet.has(n.parentId)),
  );
  // group 在前、子节点其次，避免 Parent node not found；无 groupNode 的旧快照全部落在 standaloneOldNodes
  const orderedOldNodes = [...groupOldNodes, ...childOldNodes, ...standaloneOldNodes];

  const nextParentIdByOldId = new Map<string, string | undefined>();
  for (const n of orderedOldNodes) {
    const shouldAttachToCopiedParent =
      !!n.parentId &&
      copiedOldIdSet.has(n.parentId) &&
      n.type !== "groupNode";
    const newParentId = shouldAttachToCopiedParent
      ? idMap.get(n.parentId as string)
      : undefined;
    nextParentIdByOldId.set(n.id, newParentId);
  }

  const movableNodes = orderedOldNodes.filter((n) => !nextParentIdByOldId.get(n.id));
  const anchorNodes = movableNodes.length > 0 ? movableNodes : orderedOldNodes;

  let minX = Infinity;
  let minY = Infinity;
  for (const n of anchorNodes) {
    const abs = n.position;
    minX = Math.min(minX, abs.x);
    minY = Math.min(minY, abs.y);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { ok: false, error: "无法计算插入锚点" };
  }

  const deltaX = insertAnchorFlow.x - minX;
  const deltaY = insertAnchorFlow.y - minY;

  const flowNodes: Node[] = orderedOldNodes.map((n) => {
    const newId = idMap.get(n.id) as string;
    const rawData = remapPredecessorNodeOrderFields(
      stripLinkedSnippetFieldsForInsert(
        sanitizeNodeData(n.data),
      ) as Record<string, unknown>,
      idMap,
    );
    const newParentId = nextParentIdByOldId.get(n.id);

    const position =
      newParentId != null
        ? n.position
        : { x: n.position.x + deltaX, y: n.position.y + deltaY };

    const node: Node = {
      id: newId,
      type: n.type,
      position,
      data: rawData as Node["data"],
      selected: true,
    };
    if (newParentId !== undefined) node.parentId = newParentId;
    if (n.width !== undefined) node.width = n.width;
    if (n.height !== undefined) node.height = n.height;
    if (n.draggable !== undefined)
      (node as Node & { draggable?: boolean }).draggable = n.draggable;
    if (n.zIndex !== undefined) node.zIndex = n.zIndex;
    return node;
  });

  const flowEdges: Edge[] = edgesParsed.map((e) =>
    createFlowEdge(idMap.get(e.source) as string, idMap.get(e.target) as string, {
      sourceHandle: e.sourceHandle ?? "out",
      targetHandle: e.targetHandle ?? "in",
      animated: e.animated,
      data: e.data,
      type: e.type,
      selected: true,
    }),
  );

  const newNodeIds = orderedOldNodes.map((n) => idMap.get(n.id) as string);

  return { ok: true, nodes: flowNodes, edges: flowEdges, newNodeIds };
}
