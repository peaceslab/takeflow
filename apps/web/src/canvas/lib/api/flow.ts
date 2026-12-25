/**
 * Flow 相关 API
 */

import { $get, $post, $put, $patch, $delete, type FetchOptions } from "./fetch";
import type {
  CreateEdgeCommand,
  CreateNodeCommand,
  DeleteElementsCommand,
  PatchEdgeCommand,
  PatchNodeCommand,
  ReconnectEdgeCommand,
  RegroupCommand,
  UngroupCommand,
} from "@canvas/lib/flow/flowCanvasCommands";
import {
  flowRequestFetchOpts,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";

/**
 * Flow 项目
 */
export interface FlowProject {
  id: string;
  /** 创建者 */
  user_id?: string;
  owner_type?: string;
  owner_id?: string;
  /** 所属文件夹；未分类为 null */
  folder_id?: string | null;
  name: string;
  description?: string;
  cover_url?: string;
  viewport?: { x: number; y: number; zoom: number };
  is_hidden?: boolean | null;
  is_admin_hidden?: boolean | null;
  /** 团队内全员可见（只读）；仅 owner_type=team 时有意义 */
  is_team_public?: boolean | null;
  /** 团队公开档位；is_team_public=true 时为 view | edit */
  team_public_permission?: 'view' | 'edit' | null;
  /** 当前用户对该画布的有效权限；详情接口返回，列表接口由 RPC 拼接 */
  permission?: FlowSharePermission;
  /** 存在进行中的迁入团队任务时为 true（详情接口） */
  migrationInProgress?: boolean;
  /** 创建者昵称（团队 library 列表批量补全） */
  creator_username?: string | null;
  /** 创建者头像 URL（团队 library 列表批量补全） */
  creator_avatar_url?: string | null;
  created_at: string;
  updated_at: string;
}

/** Flow 画布文件夹（与个人/团队空间一致） */
export interface FlowFolder {
  id: string;
  user_id?: string;
  created_by?: string;
  owner_type?: string;
  owner_id?: string;
  parent_id?: string | null;
  name: string;
  is_hidden?: boolean | null;
  is_admin_hidden?: boolean | null;
  /** 该文件夹内画布数量（列表接口返回） */
  project_count?: number;
  created_at: string;
  updated_at: string;
}

/** GET /flow/library 合并列表单行（可辨识联合，便于按 kind 收窄 item） */
export type FlowLibraryRow =
  | { kind: "folder"; item: FlowFolder }
  | { kind: "project"; item: FlowProject };

export type FlowProjectSource = "all" | "created_by_me" | "shared_with_me";

export type FlowLibrarySortBy = "name" | "created_at" | "updated_at";

export type FlowLibrarySortDir = "asc" | "desc";

/**
 * Flow 节点（数据库格式）
 */
export interface FlowNodeDb {
  id: string;
  project_id: string;
  parent_id?: string | null;
  name?: string; // 节点名称（用户可自定义）
  type: string;
  position_x: number;
  position_y: number;
  width?: number;
  height?: number;
  provider?: string;
  prompt?: string;
  result?: string;
  status: string;
  task_id?: string;
  task_status?: string;
  task_error?: string;
  metadata: Record<string, unknown>; // 包含 items, task_items_count, isExpanded 等
  error?: string;
  task_items_count?: number; // 任务 items 数量（从 metadata 或后端计算获取）
  created_at: string;
  updated_at: string;
}

/**
 * Flow 边（数据库格式）
 */
export interface FlowEdgeDb {
  id: string;
  project_id: string;
  source_node_id: string;
  target_node_id: string;
  animated: boolean;
  config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/**
 * Flow 节点（前端格式）
 */
export interface FlowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  parentId?: string;
  extent?: "parent" | [number, number, number, number];
  width?: number;
  height?: number;
  data: {
    prompt?: string;
    provider?: string;
    result?: string;
    status?: string;
    task_id?: string;
    task_items_count?: number;
    items?: Array<{ id: string; url: string; metadata?: Record<string, unknown> }>; // 从 metadata 中读取
    [key: string]: unknown;
  };
}

/**
 * Flow 边（前端格式）
 */
export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  animated?: boolean;
  data?: Record<string, unknown>;
}

/**
 * 创建 Flow 项目
 * 注意：$post 会自动提取 responseData.data，所以返回的是 FlowProject 对象
 */
export async function createFlowProject(params: {
  name: string;
  description?: string;
  /** 创建在指定文件夹内 */
  folder_id?: string;
}): Promise<FlowProject> {
  return $post<FlowProject>("/flow/projects", params);
}

/**
 * 获取 Flow 项目（包含节点和边）
 * 注意：$get 会自动提取 responseData.data，所以返回的是 { project: FlowProject; nodes: FlowNodeDb[]; edges: FlowEdgeDb[] }
 */
export async function getFlowProject(projectId: string): Promise<{
  project: FlowProject;
  nodes: FlowNodeDb[];
  edges: FlowEdgeDb[];
  /** assetId → file_size，用于跳过 OSS image/info */
  assetFileSizes?: Record<string, number>;
}> {
  return $get(`/flow/projects/${projectId}`);
}

/** 任务列表「查看」守卫：当前用户是否可打开该画布 */
export async function getFlowProjectAccess(
  projectId: string,
): Promise<{ canOpen: boolean }> {
  return $get(`/flow/projects/${projectId}/access`);
}

/**
 * 获取节点列表（轻量，用于批量加载）
 * 注意：$get 会自动提取 responseData.data，所以返回的是 FlowNodeDb[]
 */
export async function getFlowNodes(projectId: string): Promise<FlowNodeDb[]> {
  return $get(`/flow/projects/${projectId}/nodes`);
}

/**
 * 获取任务的 items（按需加载，展开时使用）
 */
export async function getTaskItems(taskId: string): Promise<{
  data: Array<{
    id: string;
    url: string;
    thumbnail?: string;
    metadata?: Record<string, unknown>;
  }>;
}> {
  return $get(`/flow/projects/tasks/${taskId}/items`);
}

export const FLOW_MUTATION_COMMAND_TYPES = [
  "create_node",
  "patch_node",
  "create_edge",
  "patch_edge",
] as const;

export const FLOW_OPERATION_COMMAND_TYPES = [
  "delete_elements",
  "reconnect_edge",
  "ungroup",
  "regroup",
] as const;

export type FlowMutationCommand =
  | CreateNodeCommand
  | PatchNodeCommand
  | CreateEdgeCommand
  | PatchEdgeCommand;

export type FlowOperationCommand =
  | DeleteElementsCommand
  | ReconnectEdgeCommand
  | UngroupCommand
  | RegroupCommand;

export interface FlowCommandBatchRequest<TCommand> {
  batchId: string;
  commands: TCommand[];
}

export interface FlowCommandBatchResponse {
  batchId: string;
  applied: {
    commandIds: string[];
    nodeIds: string[];
    edgeIds: string[];
  };
}

export function isFlowMutationCommand(
  command: { type: string },
): command is FlowMutationCommand {
  return (FLOW_MUTATION_COMMAND_TYPES as readonly string[]).includes(command.type);
}

export function isFlowOperationCommand(
  command: { type: string },
): command is FlowOperationCommand {
  return (FLOW_OPERATION_COMMAND_TYPES as readonly string[]).includes(command.type);
}

function assertMutationCommands(
  commands: readonly { type: string }[],
): asserts commands is FlowMutationCommand[] {
  for (const command of commands) {
    if (!isFlowMutationCommand(command)) {
      throw new Error(`mutations do not accept ${command.type}`);
    }
  }
}

function assertOperationCommands(
  commands: readonly { type: string }[],
): asserts commands is FlowOperationCommand[] {
  for (const command of commands) {
    if (!isFlowOperationCommand(command)) {
      throw new Error(`operations do not accept ${command.type}`);
    }
  }
}

/**
 * 提交画布 mutations：只接受 create/patch node 与 edge。
 * HTTP body 为扁平命令对象，禁止再包一层 payload。
 */
export async function submitFlowMutations(
  projectId: string,
  body: FlowCommandBatchRequest<FlowMutationCommand>,
  scope?: FlowProjectRequestScope,
): Promise<FlowCommandBatchResponse> {
  assertMutationCommands(body.commands);
  return $post<FlowCommandBatchResponse>(
    `/flow/projects/${projectId}/mutations`,
    body,
    flowRequestFetchOpts(scope),
  );
}

/**
 * 提交画布 operations：delete_elements / reconnect_edge / ungroup / regroup。
 */
export async function submitFlowOperations(
  projectId: string,
  body: FlowCommandBatchRequest<FlowOperationCommand>,
  scope?: FlowProjectRequestScope,
): Promise<FlowCommandBatchResponse> {
  assertOperationCommands(body.commands);
  return $post<FlowCommandBatchResponse>(
    `/flow/projects/${projectId}/operations`,
    body,
    flowRequestFetchOpts(scope),
  );
}

/**
 * 更新 Flow 项目信息
 * 注意：$put 会自动提取 responseData.data，所以返回的是 FlowProject
 */
export async function updateFlowProject(projectId: string, params: {
  name?: string;
  description?: string;
  cover_url?: string;
  /** 移动到某文件夹；传 `root` 表示移回未分类 */
  folder_id?: string;
  is_hidden?: boolean;
  /** 团队画布「隐藏」（admin+） */
  is_admin_hidden?: boolean;
  is_team_public?: boolean;
  team_public_permission?: 'view' | 'edit';
}): Promise<FlowProject> {
  return $put(`/flow/projects/${projectId}`, params);
}

/**
 * 删除 Flow 项目
 */
export async function deleteFlowProject(projectId: string): Promise<void> {
  return $delete(`/flow/projects/${projectId}`);
}

/**
 * 获取用户的 Flow 项目列表
 * 注意：$get 会自动提取 responseData.data，所以返回的是 { data: FlowProject[], total, page, limit, hasMore }
 */
export async function getFlowProjects(
  params?: {
    page?: number;
    limit?: number;
    /** `root`：仅未分类；具体 id：某文件夹内；不传：全部（兼容首页等） */
    folder_id?: string;
  },
  requestScope?: FlowProjectRequestScope,
): Promise<{
  data: FlowProject[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  const query = new URLSearchParams();
  if (params?.page) query.append("page", params.page.toString());
  if (params?.limit) query.append("limit", params.limit.toString());
  if (params?.folder_id !== undefined && params.folder_id !== "") {
    query.append("folder_id", params.folder_id);
  }

  return $get(`/flow/projects?${query.toString()}`, flowRequestFetchOpts(requestScope));
}

/**
 * 文件夹 + 项目统一列表（服务端排序后分页）
 */
export async function getFlowLibrary(params?: {
  page?: number;
  limit?: number;
  folder_id?: string;
  /** 默认 all；仅文件夹或仅项目时分页在该子集上正确 */
  entry_kind?: "all" | "folder" | "project";
  /** 名称子串搜索（服务端过滤，当前目录范围内） */
  q?: string;
  /** project 来源筛选（仅影响 project 行；folder 行仍展示当前目录下自己的文件夹树） */
  projectSource?: FlowProjectSource;
  /** 团队 + 全部来源时：隐藏对当前用户为空的文件夹（H3） */
  hideEmptyFolders?: boolean;
  /** 缺省由服务端按修改时间倒序 */
  sortBy?: FlowLibrarySortBy;
  sortDir?: FlowLibrarySortDir;
}): Promise<{
  data: FlowLibraryRow[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  const query = new URLSearchParams();
  if (params?.page) query.append("page", params.page.toString());
  if (params?.limit) query.append("limit", params.limit.toString());
  if (params?.folder_id !== undefined && params.folder_id !== "") {
    query.append("folder_id", params.folder_id);
  }
  if (params?.entry_kind && params.entry_kind !== "all") {
    query.append("entry_kind", params.entry_kind);
  }
  const qTrim = params?.q?.trim();
  if (qTrim) {
    query.append("q", qTrim);
  }
  if (params?.projectSource && params.projectSource !== "all") {
    query.append("projectSource", params.projectSource);
  }
  if (params?.hideEmptyFolders) {
    query.append("hideEmptyFolders", "true");
  }
  if (params?.sortBy) {
    query.append("sortBy", params.sortBy);
  }
  if (params?.sortDir) {
    query.append("sortDir", params.sortDir);
  }
  const qs = query.toString();
  return $get(qs ? `/flow/library?${qs}` : "/flow/library");
}

/**
 * 文件夹列表（默认仅根级；传 `parent_id` 可列出子文件夹）
 */
export async function listFlowFolders(params?: {
  parent_id?: string;
}): Promise<FlowFolder[]> {
  const query = new URLSearchParams();
  if (params?.parent_id !== undefined && params.parent_id !== "") {
    query.append("parent_id", params.parent_id);
  }
  const qs = query.toString();
  return $get(qs ? `/flow/folders?${qs}` : "/flow/folders");
}

/** 获取单个文件夹（面包屑 / 校验）。可显式指定个人或团队请求头。 */
export async function getFlowFolder(
  folderId: string,
  options?: Pick<FetchOptions, "teamIdHeaderOverride" | "omitTeamContext">,
): Promise<FlowFolder> {
  return $get(`/flow/folders/${folderId}`, options);
}

export async function createFlowFolder(body: {
  name: string;
  parent_id?: string | null;
}): Promise<FlowFolder> {
  return $post<FlowFolder>("/flow/folders", body);
}

export async function updateFlowFolder(
  folderId: string,
  body: { name?: string; is_hidden?: boolean; is_admin_hidden?: boolean },
): Promise<FlowFolder> {
  return $put<FlowFolder>(`/flow/folders/${folderId}`, body);
}

export async function deleteFlowFolder(folderId: string): Promise<void> {
  return $delete(`/flow/folders/${folderId}`);
}

/** Flow 分享权限 */
export type FlowSharePermission = "view" | "edit";

export interface FlowShareLink {
  id: string;
  project_id: string;
  token: string;
  permission: FlowSharePermission;
  team_id: string | null;
  created_by: string;
  revoked_at: string | null;
  expires_at: string | null;
  created_at: string;
  share_url: string;
}

export interface FlowProjectGrant {
  id: string;
  resource_type: string;
  resource_id: string;
  grantee_user_id: string;
  permission: FlowSharePermission;
  granted_by: string;
  team_id: string | null;
  share_link_id: string | null;
  created_at: string;
  grantee_username?: string | null;
  grantee_avatar_url?: string | null;
  grantee_team_role?: string | null;
}

export interface FlowGrantSkippedResult {
  skipped: true;
  reason: "ADMIN_DEFAULT_VISIBLE";
  message: string;
}

export async function getFlowShareLink(projectId: string): Promise<FlowShareLink> {
  return $get<FlowShareLink>(`/flow/projects/${projectId}/share-link`);
}

export async function createFlowShareLink(
  projectId: string,
  body: { permission: FlowSharePermission },
): Promise<FlowShareLink> {
  return $post<FlowShareLink>(`/flow/projects/${projectId}/share-link`, body);
}

export async function revokeFlowShareLink(
  projectId: string,
): Promise<{ success: true }> {
  return $delete<{ success: true }>(`/flow/projects/${projectId}/share-link`);
}

export interface FlowShareLinkPreview {
  permission: FlowSharePermission;
  owner_type: string;
  team_id: string | null;
  project_id: string;
  project_name: string;
}

export interface FlowShareRedeemResult {
  project_id: string;
  permission: FlowSharePermission;
  owner_type: string;
  team_id: string | null;
}

export async function previewFlowShareLink(token: string): Promise<FlowShareLinkPreview> {
  return $get<FlowShareLinkPreview>(`/flow/share-links/${encodeURIComponent(token)}`);
}

export type RedeemFlowShareLinkOptions = {
  /** 个人画布兑换时不携带团队头 */
  omitTeamContext?: boolean;
  /** 团队画布兑换时显式指定团队 id（与侧栏上下文无关） */
  teamIdHeaderOverride?: string;
};

export async function redeemFlowShareLink(
  token: string,
  options?: RedeemFlowShareLinkOptions,
): Promise<FlowShareRedeemResult> {
  return $post<FlowShareRedeemResult>(
    `/flow/share-links/${encodeURIComponent(token)}/redeem`,
    {},
    {
      omitTeamContext: options?.omitTeamContext,
      teamIdHeaderOverride: options?.teamIdHeaderOverride,
    },
  );
}

export async function getFlowAccessors(projectId: string): Promise<{
  grants: FlowProjectGrant[];
}> {
  return $get<{ grants: FlowProjectGrant[] }>(`/flow/projects/${projectId}/accessors`);
}

export async function createFlowGrant(
  projectId: string,
  body: { grantee_user_id: string; permission: FlowSharePermission },
): Promise<FlowProjectGrant | FlowGrantSkippedResult> {
  return $post<FlowProjectGrant | FlowGrantSkippedResult>(
    `/flow/projects/${projectId}/grants`,
    body,
  );
}

export async function deleteFlowGrant(
  projectId: string,
  grantId: string,
): Promise<{ success: true }> {
  return $delete<{ success: true }>(
    `/flow/projects/${projectId}/grants/${grantId}`,
  );
}

export async function updateFlowGrant(
  projectId: string,
  grantId: string,
  body: { permission: FlowSharePermission },
): Promise<FlowProjectGrant> {
  return $patch<FlowProjectGrant>(
    `/flow/projects/${projectId}/grants/${grantId}`,
    body,
  );
}

export interface AgentProjectBudget {
  enabled: boolean;
  thresholdCredits: number;
  remindedThreshold: number | null;
  spentCents: number;
  shouldRemind: boolean;
  canEdit: boolean;
}

export function getAgentProjectBudget(projectId: string) {
  return $get<AgentProjectBudget>(`/flow/projects/${projectId}/agent-budget`);
}

export function patchAgentProjectBudget(
  projectId: string,
  patch: Partial<Pick<AgentProjectBudget, "enabled" | "thresholdCredits" | "remindedThreshold">>,
) {
  return $patch<AgentProjectBudget>(`/flow/projects/${projectId}/agent-budget`, patch);
}

