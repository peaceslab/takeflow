/**
 * 工作流模板（快照）API
 */

import { $get, $post, $put } from "./fetch";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import type {
  WorkflowSnippetDetail,
  WorkflowSnippetListResponse,
  WorkflowSnippetScope,
} from "@canvas/types/workflowSnippet";
import { workflowSnippetFetchOpts } from "@canvas/lib/api/workflow-snippet-fetch";

export async function listWorkflowSnippets(
  params: {
    scope: WorkflowSnippetScope;
    page?: number;
    pageSize?: number;
    keyword?: string;
  },
  requestScope?: CanvasRequestScope,
): Promise<WorkflowSnippetListResponse> {
  return $get<WorkflowSnippetListResponse>("/workflow-snippets", {
    params: {
      scope: params.scope,
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 20,
      ...(params.keyword?.trim()
        ? { keyword: params.keyword.trim() }
        : {}),
    },
    ...workflowSnippetFetchOpts(requestScope),
  });
}

export async function getWorkflowSnippetById(
  id: string,
  requestScope?: CanvasRequestScope,
): Promise<WorkflowSnippetDetail> {
  return $get<WorkflowSnippetDetail>(`/workflow-snippets/${id}`, {
    ...workflowSnippetFetchOpts(requestScope),
  });
}

export async function createWorkflowSnippet(
  body: {
    name: string;
    description?: string | null;
    cover_url?: string | null;
    visibility?: "private" | "team";
    snapshot: Record<string, unknown>;
  },
  requestScope?: CanvasRequestScope,
): Promise<WorkflowSnippetDetail> {
  const payload: Record<string, unknown> = {
    name: body.name.trim(),
    snapshot: body.snapshot,
  };
  if (body.visibility !== undefined) {
    payload.visibility = body.visibility;
  } else if (!requestScope?.teamIdHeaderOverride) {
    payload.visibility = "private";
  }
  const desc = body.description?.trim();
  if (desc) payload.description = desc;
  const cover = body.cover_url?.trim();
  if (cover) payload.cover_url = cover;
  return $post<WorkflowSnippetDetail>("/workflow-snippets", payload, {
    ...workflowSnippetFetchOpts(requestScope),
  });
}

export async function updateWorkflowSnippet(
  id: string,
  body: {
    version: number;
    name: string;
    description?: string | null;
    cover_url?: string | null;
    snapshot: Record<string, unknown>;
  },
  requestScope?: CanvasRequestScope,
): Promise<WorkflowSnippetDetail> {
  const payload: Record<string, unknown> = {
    version: body.version,
    name: body.name.trim(),
    snapshot: body.snapshot,
    description:
      body.description === null || body.description === undefined
        ? ""
        : body.description,
    cover_url: body.cover_url?.trim() ?? "",
  };
  return $put<WorkflowSnippetDetail>(`/workflow-snippets/${id}`, payload, {
    ...workflowSnippetFetchOpts(requestScope),
  });
}
