/**
 * 画布页将当前 flow 的 owner 与 API 所需的 X-Team-Id 语义注册到此，
 * 供非 React 代码与部分 API 调用读取。
 */
export type CanvasRequestScope = {
  teamIdHeaderOverride?: string;
  omitTeamContext?: boolean;
};

const scopeByWorkflowId = new Map<string, CanvasRequestScope>();

export function setCanvasRequestScope(
  workflowId: string,
  options: CanvasRequestScope,
) {
  scopeByWorkflowId.set(workflowId, options);
}

export function clearCanvasRequestScope(workflowId: string) {
  scopeByWorkflowId.delete(workflowId);
}

export function getCanvasRequestScope(
  workflowId: string | undefined,
): CanvasRequestScope | undefined {
  if (!workflowId) return undefined;
  return scopeByWorkflowId.get(workflowId);
}
