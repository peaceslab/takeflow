/**
 * 资产相关 API
 */

import { $get, $post, $delete, $put } from "./fetch";
import { assetOwnerRequestOptions } from "@canvas/lib/assets/assetLibraryScopeTabs";
import type { Asset, AssetListScope } from "@canvas/types/asset";

type AssetSourceNodeType =
  | "uploadNode"
  | "imageNode"
  | "videoNode"
  | "audioNode"
  | "processedImageNode"
  | "processedVideoNode"
  | "processedAudioNode";

/**
 * 获取资产列表（支持分页）
 */
export async function getAssets(params?: {
  fileType?: string;
  page?: number;
  limit?: number;
  scope?: AssetListScope;
  tagId?: string;
  projectId?: string;
  /** scope=team 时显式指定团队（与 workspace 解耦，避免个人 Tab 下误带头） */
  teamId?: string | null;
}): Promise<{
  data: Asset[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  statistics?: {
    total: number;
    image: number;
    video: number;
    audio: number;
  };
}> {
  const scope = params?.scope ?? "personal";
  const teamId = scope === "team" ? params?.teamId : null;
  return $get("/assets", {
    params: {
      fileType: params?.fileType,
      page: params?.page,
      limit: params?.limit,
      scope,
      tagId: params?.tagId,
      projectId: params?.projectId,
    },
    ...assetOwnerRequestOptions(scope, teamId),
  });
}

/**
 * 获取资产详情
 */
export async function getAsset(assetId: string): Promise<Asset> {
  return $get(`/assets/${assetId}`);
}

/**
 * 创建资产记录
 */
export async function createAsset(
  data: {
    file_name: string;
    oss_url: string;
    file_size: number;
    file_type?: string;
    task_id?: string;
    project_id?: string;
    width?: number;
    height?: number;
    duration?: number;
    source_node_type?: AssetSourceNodeType;
    input_asset_ids?: string[];
  },
  options?: {
    /** 团队分镜/画布上下文；个人场景传 null 并 omitTeamContext */
    teamId?: string | null;
    omitTeamContext?: boolean;
  },
): Promise<{
  id: string;
  file_name: string;
  oss_url: string;
  file_size: number;
  file_type?: string;
  created_at: string;
}> {
  const teamId = typeof options?.teamId === 'string' ? options.teamId.trim() : '';
  return $post('/assets', data, {
    ...(teamId
      ? { teamIdHeaderOverride: teamId }
      : options?.omitTeamContext
        ? { omitTeamContext: true }
        : {}),
  });
}

/**
 * 删除资产（会自动从关联的任务中移除该项）
 * 须与列表相同的 scope/teamId，避免侧栏工作区头覆盖当前资产库 Tab。
 */
export async function deleteAsset(
  assetId: string,
  options?: {
    scope?: AssetListScope;
    teamId?: string | null;
    ownerType?: string | null;
    ownerId?: string | null;
  },
): Promise<void> {
  const scope = options?.scope ?? "personal";
  return $delete(
    `/assets/${assetId}`,
    assetOwnerRequestOptions(scope, options?.teamId, {
      ownerType: options?.ownerType,
      ownerId: options?.ownerId,
    }),
  );
}

/**
 * 获取资产标签
 */
export async function getAssetTags(): Promise<
  Array<{
    id: string;
    name: string;
    sort_order: number;
    created_at: string;
  }>
> {
  return $get("/assets/tags");
}

/**
 * 更新资产名称与标签（单选）
 */
export async function updateAssetMeta(
  assetId: string,
  data: { title?: string; tagId?: string | null }
) {
  return $put(`/assets/${assetId}`, data);
}
