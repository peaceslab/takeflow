/**
 * 画布迁入/复制异步任务 API
 */

import { $get, $post } from "./fetch";
import {
  flowRequestFetchOpts,
  type FlowProjectRequestScope,
} from "@canvas/lib/flow/flowProjectRequestScope";

export type FlowCanvasJobType = "migrate_to_team" | "copy_project";
export type FlowCanvasJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export interface FlowCanvasJob {
  id: string;
  jobType: FlowCanvasJobType;
  status: FlowCanvasJobStatus;
  sourceProjectId: string | null;
  sourceName: string | null;
  targetProjectId: string | null;
  targetName: string | null;
  targetTeamId: string | null;
  /** 仅 completed 且存在目标画布时有意义 */
  canOpenTarget?: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface FlowCanvasJobsListResponse {
  items: FlowCanvasJob[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listFlowCanvasJobs(params?: {
  page?: number;
  pageSize?: number;
}): Promise<FlowCanvasJobsListResponse> {
  return $get("/flow/canvas-jobs", {
    params: {
      page: params?.page,
      pageSize: params?.pageSize,
    },
  });
}

export interface FlowCanvasJobCreatedResponse {
  id: string;
  jobType: FlowCanvasJobType;
  status: FlowCanvasJobStatus;
  sourceProjectId: string;
  createdAt: string;
}

export async function copyFlowProject(
  projectId: string,
  body?: { name?: string },
  requestScope?: FlowProjectRequestScope,
): Promise<FlowCanvasJobCreatedResponse> {
  return $post(
    `/flow/projects/${projectId}/copy`,
    body ?? {},
    flowRequestFetchOpts(requestScope),
  );
}

export async function migrateFlowProject(
  projectId: string,
  body: { targetTeamId: string },
  requestScope?: FlowProjectRequestScope,
): Promise<FlowCanvasJobCreatedResponse> {
  return $post(
    `/flow/projects/${projectId}/migrate-to-team`,
    body,
    flowRequestFetchOpts(requestScope),
  );
}
