/**
 * 工作流模板列表（React Query）
 */

import { useQuery } from "@tanstack/react-query";
import { listWorkflowSnippets } from "@canvas/lib/api/workflow-snippets";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import type { WorkflowSnippetScope } from "@canvas/types/workflowSnippet";

export function useWorkflowSnippetsList(
  scope: WorkflowSnippetScope,
  options: {
    enabled?: boolean;
    page?: number;
    pageSize?: number;
    keyword?: string;
    requestScope?: CanvasRequestScope;
  } = {},
) {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 20;
  const keyword = options.keyword ?? "";
  const requestScope = options.requestScope;
  const scopeKey = requestScope?.omitTeamContext
    ? "omit"
    : requestScope?.teamIdHeaderOverride ?? "none";

  return useQuery({
    queryKey: ["workflow-snippets", scopeKey, scope, page, pageSize, keyword],
    queryFn: () =>
      listWorkflowSnippets(
        {
          scope,
          page,
          pageSize,
          ...(keyword ? { keyword } : {}),
        },
        requestScope,
      ),
    enabled: options.enabled !== false,
    // 新建/更新模板后需立刻在侧栏看到列表；避免 60s 内命中空缓存不请求
    staleTime: 0,
    refetchOnMount: 'always',
  });
}
