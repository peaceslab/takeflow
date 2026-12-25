/**
 * Flow 相关 Hooks
 */

import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getFlowProject,
  getFlowNodes,
  getTaskItems,
  createFlowProject,
  updateFlowProject,
  deleteFlowProject,
  getFlowProjects,
  getFlowLibrary,
  listFlowFolders,
  getFlowFolder,
  createFlowFolder,
  updateFlowFolder,
  deleteFlowFolder,
  type FlowProjectSource,
  type FlowLibrarySortBy,
  type FlowLibrarySortDir,
  type FlowProject,
  type FlowNodeDb,
  type FlowEdgeDb,
} from "@canvas/lib/api/flow";
import { withConnectionHandles } from "@canvas/lib/flow/nodeHandles";
import { primeOssImageSizesFromFlowNodes } from "@canvas/lib/flow/primeOssImageSizes";
import { useContextStore } from "@canvas/stores/contextStore";
import {
  flowRequestFetchOpts,
  flowRequestScopeCacheKey,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";
import type { Node, Edge, CoordinateExtent } from "@xyflow/react";

/** 列表/库请求与 workspace + currentTeamId 对齐（fetch 按 workspace 决定是否带 X-Team-Id） */
export function useFlowContextQueryKey() {
  const workspace = useContextStore((s) => s.workspace);
  const currentTeamId = useContextStore((s) => s.currentTeamId);
  return [workspace, currentTeamId ?? "-"] as const;
}

function getExtentFromMetadata(
  metadata: Record<string, unknown> | undefined,
): "parent" | CoordinateExtent | undefined {
  const raw = metadata?.extent;
  if (raw === "parent") return "parent";
  if (
    Array.isArray(raw) &&
    raw.length === 2 &&
    Array.isArray(raw[0]) &&
    Array.isArray(raw[1]) &&
    raw[0].length === 2 &&
    raw[1].length === 2 &&
    raw[0].every((v) => typeof v === "number") &&
    raw[1].every((v) => typeof v === "number")
  ) {
    return raw as CoordinateExtent;
  }
  return undefined;
}

/**
 * 获取 Flow 项目（包含节点和边）
 * 每次进入页面都获取最新数据，不使用缓存
 */
export function useFlowProject(projectId: string | undefined) {
  return useQuery({
    queryKey: ["flow-project", projectId],
    queryFn: async () => {
      const data = await getFlowProject(projectId!);
      // React 订阅前同步注入 file_size，避免首屏先走错误 resize
      primeOssImageSizesFromFlowNodes(data.nodes, data.assetFileSizes);
      return data;
    },
    enabled: !!projectId && projectId !== "new",
    staleTime: 0, // 不使用缓存，每次都获取最新数据
    gcTime: 0, // 不保留缓存数据
    refetchOnMount: true, // 每次挂载时重新获取
    refetchOnWindowFocus: false, // 窗口聚焦时不重新获取（避免干扰）
  });
}

/**
 * 获取节点列表（轻量，用于批量加载）
 */
export function useFlowNodes(projectId: string | undefined) {
  return useQuery({
    queryKey: ["flow-nodes", projectId],
    queryFn: () => getFlowNodes(projectId!),
    enabled: !!projectId && projectId !== "new",
    staleTime: 5 * 60 * 1000, // 5分钟缓存
  });
}

/**
 * 获取任务的 items（按需加载，展开时使用）
 */
export function useTaskItems(taskId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["task-items", taskId],
    queryFn: () => getTaskItems(taskId!),
    enabled: enabled && !!taskId,
    staleTime: 10 * 60 * 1000, // 10分钟缓存
  });
}

/**
 * 创建 Flow 项目
 */
export function useCreateFlowProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createFlowProject,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flow-projects"] });
      queryClient.invalidateQueries({ queryKey: ["flow-folders"] });
      queryClient.invalidateQueries({ queryKey: ["flow-library"] });
    },
  });
}

/**
 * 更新 Flow 项目
 */
export function useUpdateFlowProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      ...params
    }: { projectId: string } & Parameters<typeof updateFlowProject>[1]) =>
      updateFlowProject(projectId, params),
    onSuccess: (updatedProject, variables) => {
      // 更新缓存中的项目信息
      // getFlowProject 返回 { project, nodes, edges }，所以需要更新 project 字段
      queryClient.setQueryData(
        ["flow-project", variables.projectId],
        (
          oldData:
            | { project: FlowProject; nodes: FlowNodeDb[]; edges: FlowEdgeDb[] }
            | undefined,
        ) => {
          if (!oldData) return oldData;
          return {
            ...oldData,
            project: updatedProject, // 更新项目信息
          };
        },
      );
      // 刷新项目列表（这个需要重新获取，因为可能有分页等）
      queryClient.invalidateQueries({ queryKey: ["flow-projects"] });
      queryClient.invalidateQueries({ queryKey: ["flow-folders"] });
      queryClient.invalidateQueries({ queryKey: ["flow-library"] });
    },
  });
}

/**
 * 删除 Flow 项目
 */
export function useDeleteFlowProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteFlowProject,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flow-projects"] });
      queryClient.invalidateQueries({ queryKey: ["flow-folders"] });
      queryClient.invalidateQueries({ queryKey: ["flow-library"] });
    },
  });
}

/**
 * 获取用户的 Flow 项目列表
 * @param requestScope 显式指定时与资产库 Tab 等场景对齐；不传则沿用侧栏 workspace
 */
export function useFlowProjects(
  params?: { page?: number; limit?: number; folder_id?: string },
  options?: {
    enabled?: boolean;
    requestScope?: FlowProjectRequestScope;
    /** 与 requestScope 并列的 queryKey 片段（如 asset scope 的 team id） */
    scopeQueryKey?: string;
  },
) {
  const contextKey = useFlowContextQueryKey();
  const explicitScope = options?.requestScope;
  const scopeKey =
    options?.scopeQueryKey ??
    (explicitScope !== undefined
      ? flowRequestScopeCacheKey(explicitScope)
      : "workspace");
  const enabled = options?.enabled !== false;

  return useQuery({
    queryKey: ["flow-projects", contextKey, scopeKey, params],
    queryFn: () => getFlowProjects(params, explicitScope),
    enabled,
    staleTime: 0, // 不使用缓存，每次都获取最新数据
    gcTime: 0, // 不保留缓存数据
    refetchOnMount: true, // 每次挂载时重新获取
  });
}

/**
 * 获取用户的 Flow 项目列表（无限滚动）
 * @param listFolderId `root`：仅未分类画布；具体 UUID：某文件夹内；不传：全部（兼容首页）
 */
export function useInfiniteFlowProjects(
  limit = 20,
  listFolderId?: string,
) {
  const contextKey = useFlowContextQueryKey();
  return useInfiniteQuery({
    queryKey: [
      "flow-projects",
      "infinite",
      contextKey,
      limit,
      listFolderId ?? "all",
    ],
    queryFn: ({ pageParam = 1 }) =>
      getFlowProjects({
        page: pageParam as number,
        limit,
        ...(listFolderId !== undefined
          ? { folder_id: listFolderId }
          : {}),
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (lastPage.hasMore) {
        return lastPage.page + 1;
      }
      return undefined;
    },
    staleTime: 0, // 不使用缓存，每次都获取最新数据
    gcTime: 0, // 不保留缓存数据
    refetchOnMount: true, // 每次挂载时重新获取
  });
}

/**
 * 文件夹 + 项目统一列表（无限滚动，排序由服务端完成）
 */
export function useInfiniteFlowLibrary(
  limit = 20,
  listFolderId?: string,
  entryKind: "all" | "folder" | "project" = "all",
  /** 防抖后的搜索词；空表示不过滤 */
  search = "",
  projectSource: FlowProjectSource = "all",
  /** 团队 + 全部来源：隐藏对当前用户为空的文件夹（H3） */
  hideEmptyFolders = false,
  sortBy: FlowLibrarySortBy = "updated_at",
  sortDir: FlowLibrarySortDir = "desc",
  enabled = true,
) {
  const contextKey = useFlowContextQueryKey();
  return useInfiniteQuery({
    queryKey: [
      "flow-library",
      "infinite",
      contextKey,
      limit,
      listFolderId ?? "all",
      entryKind,
      search,
      projectSource,
      hideEmptyFolders,
      sortBy,
      sortDir,
    ],
    queryFn: ({ pageParam = 1 }) =>
      getFlowLibrary({
        page: pageParam as number,
        limit,
        ...(listFolderId !== undefined
          ? { folder_id: listFolderId }
          : {}),
        entry_kind: entryKind,
        ...(search ? { q: search } : {}),
        ...(projectSource !== "all" ? { projectSource } : {}),
        ...(hideEmptyFolders ? { hideEmptyFolders: true } : {}),
        sortBy,
        sortDir,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (lastPage.hasMore) {
        return lastPage.page + 1;
      }
      return undefined;
    },
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: true,
    enabled,
  });
}

/** 宽松 UUID 格式（含 124 迁移 md5 派生 id， variant 位可能非 8/9/a/b） */
export function isFlowFolderUuid(id: string | null | undefined): id is string {
  if (!id || typeof id !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    id.trim(),
  );
}

export function useFlowFolder(
  folderId: string | undefined,
  enabled = true,
  scope?: FlowProjectRequestScope,
) {
  const contextKey = useFlowContextQueryKey();
  const scopeKey = scope ? flowRequestScopeCacheKey(scope) : null;
  return useQuery({
    queryKey: ["flow-folder", scopeKey ?? contextKey, folderId],
    queryFn: () =>
      getFlowFolder(folderId!, scope ? flowRequestFetchOpts(scope) : undefined),
    enabled: enabled && isFlowFolderUuid(folderId),
    staleTime: 60 * 1000,
  });
}

/**
 * 某一级目录下的文件夹列表（不传 `parentId` 表示根目录下的文件夹）
 */
export function useFlowFolders(parentId?: string, enabled = true) {
  const contextKey = useFlowContextQueryKey();
  return useQuery({
    queryKey: ["flow-folders", contextKey, parentId ?? "root"],
    queryFn: () =>
      listFlowFolders(
        parentId !== undefined ? { parent_id: parentId } : undefined,
      ),
    enabled,
    staleTime: 0,
  });
}

export function useCreateFlowFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createFlowFolder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flow-folders"] });
      queryClient.invalidateQueries({ queryKey: ["flow-library"] });
    },
  });
}

export function useUpdateFlowFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      folderId,
      ...body
    }: { folderId: string } & Parameters<typeof updateFlowFolder>[1]) =>
      updateFlowFolder(folderId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flow-folders"] });
      queryClient.invalidateQueries({ queryKey: ["flow-folder"] });
      queryClient.invalidateQueries({ queryKey: ["flow-library"] });
    },
  });
}

export function useDeleteFlowFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteFlowFolder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flow-folders"] });
      queryClient.invalidateQueries({ queryKey: ["flow-projects"] });
      queryClient.invalidateQueries({ queryKey: ["flow-library"] });
    },
  });
}

/**
 * 转换数据库格式到前端格式
 */
export function convertDbNodesToFlowNodes(
  nodes: FlowNodeDb[] | undefined,
): Node[] {
  if (!nodes || !Array.isArray(nodes)) {
    return [];
  }
  const sortNodesParentFirst = (input: FlowNodeDb[]): FlowNodeDb[] => {
    const byId = new Map(input.map((node) => [node.id, node]));
    const childrenByParent = new Map<string, FlowNodeDb[]>();
    for (const node of input) {
      if (!node.parent_id) continue;
      const list = childrenByParent.get(node.parent_id) ?? [];
      list.push(node);
      childrenByParent.set(node.parent_id, list);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const ordered: FlowNodeDb[] = [];

    const visit = (node: FlowNodeDb) => {
      if (visited.has(node.id)) return;
      if (visiting.has(node.id)) return;
      visiting.add(node.id);

      if (node.parent_id) {
        const parent = byId.get(node.parent_id);
        if (parent) visit(parent);
      }

      visiting.delete(node.id);
      visited.add(node.id);
      ordered.push(node);

      const children = childrenByParent.get(node.id) ?? [];
      for (const child of children) {
        visit(child);
      }
    };

    for (const node of input) {
      visit(node);
    }

    return ordered;
  };

  return sortNodesParentFirst(nodes)
    .filter((node) => node.type !== "directorNode")
    .map((node) => {
    const metadata = (node.metadata ?? {}) as Record<string, unknown>;
    const extent = getExtentFromMetadata(metadata);
    return withConnectionHandles({
      ...(node.parent_id ? { parentId: node.parent_id } : {}),
      ...(extent ? { extent } : {}),
      id: node.id,
      type: node.type,
      position: { x: node.position_x, y: node.position_y },
      width: node.width ? Number(node.width) : undefined,
      height: node.height ? Number(node.height) : undefined,
      data: {
        name: node.name, // ✅ 添加 name 字段
        prompt: node.prompt,
        provider: node.provider,
        result: node.result,
        status:
          node.task_id && node.task_status
            ? node.task_status
            : node.status,
        task_id: node.task_id,
        task_items_count: node.task_items_count,
        error:
          node.task_id && node.task_error !== undefined
            ? node.task_error
            : node.error,
        ...(() => {
          const rest = { ...metadata };
          delete (rest as { items?: unknown }).items;
          delete (rest as { parentId?: unknown }).parentId;
          return rest;
        })(),
      },
    });
  });
}

/**
 * 转换数据库格式到前端格式
 */
export function convertDbEdgesToFlowEdges(
  edges: FlowEdgeDb[] | undefined,
): Edge[] {
  if (!edges || !Array.isArray(edges)) {
    return [];
  }
  return edges.map((edge) => {
    const config = (edge.config ?? {}) as Record<string, unknown>;
    // 兼容历史字段：早期可能写入 sourceHandleId/targetHandleId
    const rawSourceHandle = config.sourceHandle ?? config.sourceHandleId;
    const rawTargetHandle = config.targetHandle ?? config.targetHandleId;
    const sourceHandle =
      typeof rawSourceHandle === "string" ? rawSourceHandle : "out";
    const targetHandle =
      typeof rawTargetHandle === "string" ? rawTargetHandle : "in";

    return {
      id: edge.id,
      source: edge.source_node_id,
      target: edge.target_node_id,
      sourceHandle,
      targetHandle,
      animated: edge.animated,
      data: edge.config,
    };
  });
}

/**
 * 转换前端格式到数据库格式（用于保存）
 */
export function convertFlowNodesToDbFormat(nodes: Node[]): Array<{
  id: string;
  type: string;
  parentId?: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  data: Record<string, unknown>;
}> {
  return nodes.map((node) => {
    const nodeType = node.type || "textNode"; // 确保 type 是必需的字符串
    return {
      id: node.id,
      type: nodeType,
      parentId: node.parentId,
      position: node.position,
      width: node.width,
      height: node.height,
      data: node.data || {},
    };
  });
}

/**
 * 转换前端格式到数据库格式（用于保存）
 */
export function convertFlowEdgesToDbFormat(edges: Edge[]): Array<{
  id: string;
  source: string;
  target: string;
  animated?: boolean;
  data?: Record<string, unknown>;
}> {
  return edges.map((edge) => {
    const mergedConfig: Record<string, unknown> = {
      ...(edge.data ?? {}),
      sourceHandle: edge.sourceHandle ?? "out",
      targetHandle: edge.targetHandle ?? "in",
    };

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      animated: edge.animated,
      data: mergedConfig,
    };
  });
}
