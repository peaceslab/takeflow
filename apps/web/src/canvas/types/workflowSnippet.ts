/**
 * 工作流模板列表项（与 GET /workflow-snippets 列表一致，无 snapshot）
 */
export type WorkflowSnippetScope = "my" | "team";

export interface WorkflowSnippetListItem {
  id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  visibility: string;
  version: number;
  updated_at: string;
  created_at: string;
}

export interface WorkflowSnippetListResponse {
  items: WorkflowSnippetListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** GET /workflow-snippets/:id 详情（含 snapshot） */
export interface WorkflowSnippetDetail {
  id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  visibility: string;
  version: number;
  snapshot: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}
