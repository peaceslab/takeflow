"use client";

import { useFlowContext } from "@canvas/contexts/FlowContext";
import { getCanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";

/** 当前画布 project 的 API 请求 scope（优先 FlowContext，其次 canvasRequestScope 注册表） */
export function useFlowCanvasRequestScope(): FlowProjectRequestScope | undefined {
  const { projectId, workflowSnippetScope } = useFlowContext();
  return workflowSnippetScope ?? getCanvasRequestScope(projectId);
}
