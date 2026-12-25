/**
 * 分组导出为工作流快照（供创建/更新 snippet）
 */

import type { Edge, Node } from "@xyflow/react";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import {
  NODE_DEFAULT_HEIGHT,
  NODE_DEFAULT_WIDTH,
} from "@canvas/lib/flow/constants";

function getNodeSize(node: Node): { width: number; height: number } {
  const mw = node.measured?.width;
  const mh = node.measured?.height;
  const width =
    typeof mw === "number"
      ? mw
      : typeof node.width === "number"
        ? node.width
        : NODE_DEFAULT_WIDTH;
  const height =
    typeof mh === "number"
      ? mh
      : typeof node.height === "number"
        ? node.height
        : NODE_DEFAULT_HEIGHT;
  return { width, height };
}

function cleanNodeData(data: Record<string, unknown>): Record<string, unknown> {
  const d = { ...data };
  delete d.selected;
  delete d.dragging;
  if (d.status === "processing") {
    const hasResult =
      d.result !== undefined &&
      d.result !== null &&
      !(typeof d.result === "string" && d.result.length === 0);
    d.status = hasResult ? "completed" : "idle";
  }
  if ("task_id" in d) delete d.task_id;
  // 模板导出不包含画布侧「关联工作流」运行时字段
  delete d.linkedSnippetId;
  delete d.linkedSnippetVersion;
  delete d.linkedSnippetName;
  return d;
}

/** 分组容器：坐标原点与组内局部坐标系一致（子节点 position 为相对本组） */
function snapshotGroupNodeForExport(group: Node): Record<string, unknown> {
  const { width, height } = getNodeSize(group);
  const data =
    group.data && typeof group.data === "object" && !Array.isArray(group.data)
      ? cleanNodeData(group.data as Record<string, unknown>)
      : {};
  return {
    id: group.id,
    type: "groupNode",
    position: { x: 0, y: 0 },
    width,
    height,
    data,
  };
}

/** 子节点：保留相对 group 的 position，parentId 指向 groupId */
function snapshotMemberNodeForExport(
  node: Node,
  groupId: string,
): Record<string, unknown> {
  const { width, height } = getNodeSize(node);
  const data =
    node.data && typeof node.data === "object" && !Array.isArray(node.data)
      ? cleanNodeData(node.data as Record<string, unknown>)
      : {};
  return {
    id: node.id,
    type: node.type,
    position: { x: node.position.x, y: node.position.y },
    width,
    height,
    parentId: groupId,
    data,
  };
}

function snapshotEdge(edge: Edge): Record<string, unknown> {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? undefined,
    targetHandle: edge.targetHandle ?? undefined,
    data:
      edge.data && typeof edge.data === "object" && !Array.isArray(edge.data)
        ? { ...(edge.data as Record<string, unknown>) }
        : {},
  };
}

/**
 * 是否为可作为图片预览的 URL（与分组封面推导一致，供弹窗防御性校验）
 * 不发起网络请求。
 */
export function isLikelyImagePreviewUrl(url: string): boolean {
  const u = url.trim();
  if (!u) return false;
  if (/^data:image\//i.test(u)) return true;
  if (/\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(u)) return true;
  if (/\/image\//i.test(u)) return true;
  return false;
}

/** 从节点 data.result 解析首张可预览图片 URL（不返回视频/音频等任意 URL） */
export function deriveFirstImageUrlFromNode(node: Node): string | null {
  const data = node.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const result = data.result;
  if (typeof result !== "string" || !result.length) return null;
  const media = parseMediaObjects(result);
  const byExt = media.find(
    (m) => m.url && /\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(m.url),
  );
  if (byExt?.url) return byExt.url;
  const byImagePath = media.find((m) => m.url && /\/image\//i.test(m.url));
  if (byImagePath?.url) return byImagePath.url;
  return null;
}

/**
 * 组内成员按节点 id 稳定排序后，取首个可预览图片 URL
 */
export function deriveSuggestedCoverUrl(members: Node[]): string | null {
  const sorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
  for (const n of sorted) {
    const url = deriveFirstImageUrlFromNode(n);
    if (url) return url;
  }
  return null;
}

export type ExportGroupSnapshotResult = {
  snapshot: Record<string, unknown>;
  suggestedCoverUrl: string | null;
};

/**
 * 导出分组快照：包含 groupNode + 子成员 + 组内边（子节点 parentId 指向 group，坐标为组内局部坐标）
 */
export function exportGroupSnapshot(
  groupId: string,
  allNodes: Node[],
  allEdges: Edge[],
  projectId: string,
): ExportGroupSnapshotResult {
  const group = allNodes.find((n) => n.id === groupId && n.type === "groupNode");
  if (!group) {
    throw new Error("未找到分组节点");
  }

  const members = allNodes.filter(
    (n) => n.parentId === groupId && n.type !== "groupNode",
  );
  if (members.length === 0) {
    throw new Error("分组内至少需要一个子节点才能保存为工作流");
  }

  const memberIds = new Set(members.map((m) => m.id));
  const innerEdges = allEdges.filter(
    (e) => memberIds.has(e.source) && memberIds.has(e.target),
  );

  const membersSorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
  const nodes = [
    snapshotGroupNodeForExport(group),
    ...membersSorted.map((n) => snapshotMemberNodeForExport(n, groupId)),
  ];
  const edges = innerEdges.map((e) => snapshotEdge(e));

  const suggestedCoverUrl = deriveSuggestedCoverUrl(members);

  const snapshot = {
    version: 1,
    nodes,
    edges,
    meta: {
      sourceGroupId: groupId,
      sourceProjectId: projectId,
    },
  };

  return { snapshot, suggestedCoverUrl };
}
