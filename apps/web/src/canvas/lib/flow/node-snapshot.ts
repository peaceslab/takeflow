"use client";

import type { Edge, Node } from "@xyflow/react";

/** create autosave 短暂携带的导演场景跨画布克隆来源。 */
export const DIRECTOR_SCENE_CLONE_SOURCE_KEY = "directorSceneCloneSource" as const;
export const LEGACY_DIRECTOR_SCENE_CLONE_SOURCE_ID_KEY =
  "directorSceneCloneSourceId" as const;

export interface DirectorSceneCloneSourceV2 {
  version: 2;
  projectId: string;
  nodeId: string;
}

type NodeDataRecord = Record<string, unknown>;

function asDataRecord(data: Node["data"] | undefined): NodeDataRecord {
  return { ...((data ?? {}) as NodeDataRecord) };
}

function parseDirectorSceneCloneSourceV2(value: unknown): DirectorSceneCloneSourceV2 | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const candidate = value as Partial<DirectorSceneCloneSourceV2>;
  if (
    candidate.version !== 2 ||
    typeof candidate.projectId !== "string" ||
    candidate.projectId.trim().length === 0 ||
    typeof candidate.nodeId !== "string" ||
    candidate.nodeId.trim().length === 0
  ) {
    return null;
  }

  return {
    version: 2,
    projectId: candidate.projectId.trim(),
    nodeId: candidate.nodeId.trim(),
  };
}

/** 仅接受 v2 且来源项目、节点 ID 都有效的克隆来源。 */
export function readDirectorSceneCloneSourceV2(
  data: unknown,
): DirectorSceneCloneSourceV2 | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  return parseDirectorSceneCloneSourceV2(
    (data as NodeDataRecord)[DIRECTOR_SCENE_CLONE_SOURCE_KEY],
  );
}

/** 识别发布前系统剪贴板中的旧版导演节点克隆标记。 */
export function hasLegacyDirectorCloneTransport(data: unknown): boolean {
  return (
    !!data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    LEGACY_DIRECTOR_SCENE_CLONE_SOURCE_ID_KEY in data
  );
}

/**
 * 剥离仅用于 create 传输的导演节点字段；保留 sceneStatus / preview / 计数等摘要。
 */
export function stripDirectorNodeTransportData(
  data: Node["data"] | NodeDataRecord | undefined,
): NodeDataRecord {
  const sanitized = asDataRecord(data as Node["data"] | undefined);
  delete sanitized[DIRECTOR_SCENE_CLONE_SOURCE_KEY];
  delete sanitized[LEGACY_DIRECTOR_SCENE_CLONE_SOURCE_ID_KEY];
  delete sanitized.directorSceneCloneSceneState;
  delete sanitized.directorSnapshotClones;
  return sanitized;
}

/**
 * 复制粘贴时为 directorNode 注入克隆来源标记；非导演类型不注入。
 * `nodeType` 默认 `directorNode`。
 */
export function prepareDirectorNodeDataForClone(
  data: Node["data"] | NodeDataRecord | undefined,
  source: DirectorSceneCloneSourceV2,
  nodeType: string = "directorNode",
): NodeDataRecord {
  const next = stripDirectorNodeTransportData(data as Node["data"] | undefined);
  const validSource = parseDirectorSceneCloneSourceV2(source);
  if (nodeType !== "directorNode" || !validSource) {
    return next;
  }
  next[DIRECTOR_SCENE_CLONE_SOURCE_KEY] = validSource;
  next.sceneStatus = "copying";
  return next;
}

export function sanitizeNodeData(data: Node["data"] | undefined) {
  const sanitized = stripDirectorNodeTransportData(data);
  delete sanitized.items;
  delete sanitized.inheritLastNodeConfig;
  delete sanitized.canOpenDirector;
  delete sanitized.onOpenDirectorNode;
  // 已绑定生成任务的节点：任务字段由后端维护，autosave 不覆盖
  if (sanitized.task_id) {
    delete sanitized.status;
    delete sanitized.task_id;
    delete sanitized.result;
    delete sanitized.error;
  }
  return sanitized;
}

/**
 * create autosave 专用：在 sanitize 基础上，仅为 directorNode 保留有效 v2 克隆来源。
 */
export function sanitizeNodeDataForCreateAutosave(
  data: Node["data"] | undefined,
  nodeType?: string,
) {
  const cloneSource = readDirectorSceneCloneSourceV2(data);
  const sanitized = sanitizeNodeData(data);
  if (nodeType === "directorNode" && cloneSource) {
    sanitized[DIRECTOR_SCENE_CLONE_SOURCE_KEY] = cloneSource;
  }
  return sanitized;
}

/**
 * 克隆类场景（复制粘贴 / 画布复制 Worker）专用：
 * - 清 task_id / error / items，避免共享 generation_tasks
 * - pending|processing → idle；保留 completed|failed|idle 与 result
 * - 剥离导演节点传输字段（粘贴时再由 prepareDirectorNodeDataForClone 注入）
 */
export function sanitizeNodeDataForClone(data: Node["data"] | undefined) {
  const sanitized = stripDirectorNodeTransportData(data);
  delete sanitized.items;
  delete sanitized.inheritLastNodeConfig;
  delete sanitized.canOpenDirector;
  delete sanitized.onOpenDirectorNode;
  delete sanitized.task_id;
  delete sanitized.error;

  const rawStatus = sanitized.status;
  if (rawStatus === "pending" || rawStatus === "processing") {
    sanitized.status = "idle";
  }

  return sanitized;
}

/**
 * 同一节点的历史快照（撤销/重做）专用：
 * - 完整保留 task_id / result / status / error：撤销后必须恢复到当时的任务关联，
 *   否则一旦撤销过有 task_id 的节点就会丢失任务关联，重做也救不回来
 * - 只清掉按需加载的 items，避免历史栈占用过大
 * - 剥离传输用克隆标记与运行时回调
 */
export function snapshotNodeData(data: Node["data"] | undefined) {
  const sanitized = stripDirectorNodeTransportData(data);
  delete sanitized.items;
  delete sanitized.canOpenDirector;
  delete sanitized.onOpenDirectorNode;
  return sanitized;
}

export function serializeEdgeData(edge: Edge): Record<string, unknown> {
  return {
    ...(edge.data ?? {}),
    sourceHandle: edge.sourceHandle ?? "out",
    targetHandle: edge.targetHandle ?? "in",
  };
}
