/**
 * 任务相关 API
 */

import { $get, $delete, $post } from "./fetch";
import {
  flowRequestFetchOpts,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";

/**
 * 获取任务列表（支持分页）
 */
export async function getTasks(params?: {
  type?: "image" | "video" | "audio";
  page?: number;
  limit?: number;
}): Promise<{
  data: Array<{
    id: string;
    type: string;
    prompt: string;
    status: string;
    items?:
      | Array<{ id: string; url: string; metadata?: Record<string, unknown> }>
      | string;
    error?: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
    updatedAt?: string;
  }>;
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
  return $get("/tasks", {
    params: {
      type: params?.type,
      page: params?.page,
      limit: params?.limit,
    },
  });
}

/**
 * 获取任务详情
 */
export async function getTask(
  taskId: string,
  options?: { signal?: AbortSignal },
): Promise<{
  id: string;
  type: string;
  prompt: string;
  status: string;
  items?: Array<{
    id: string;
    url?: string;
    metadata?: Record<string, unknown>;
  }>;
  error?: string;
  createdAt: string;
  updatedAt?: string;
}> {
  return $get(`/tasks/${taskId}`, options);
}

/**
 * 删除任务中的某一项（会自动删除对应的资产）
 */
export async function deleteTaskItem(
  taskId: string,
  assetId: string
): Promise<void> {
  return $delete(`/tasks/${taskId}/items/${assetId}`);
}

/**
 * 批量获取任务状态（用于同步待处理任务）
 */
export async function batchGetTaskStatus(
  taskIds: string[],
  requestScope?: FlowProjectRequestScope,
): Promise<
  Array<{
    id: string;
    status: string;
    items?: Array<{
      id: string;
      url: string;
      metadata?: Record<string, unknown>;
    }>;
    error?: string;
  }>
> {
  return $post(
    "/tasks/batch-status",
    { taskIds },
    flowRequestFetchOpts(requestScope),
  );
}
