import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";

/** 画布 / 分镜 / 工作流模板等 API 共用的 X-Team-Id 语义 */
export type FlowProjectRequestScope = CanvasRequestScope;

type FlowProjectOwner = {
  owner_type?: string;
  owner_id?: string;
};

/**
 * 由 flow project.owner_type / owner_id 推导请求头：
 * - 团队画布：X-Team-Id = owner_id（与侧栏 workspace/currentTeamId 解耦）
 * - 个人画布：omitTeamContext
 */
export function flowProjectToRequestScope(
  project?: FlowProjectOwner | null,
): FlowProjectRequestScope | undefined {
  if (!project) return undefined;
  if (project.owner_type === "team" && project.owner_id) {
    return { teamIdHeaderOverride: project.owner_id };
  }
  return { omitTeamContext: true };
}

export function flowRequestFetchOpts(
  scope?: FlowProjectRequestScope,
): Pick<FlowProjectRequestScope, "teamIdHeaderOverride" | "omitTeamContext"> {
  if (!scope) return {};
  if (scope.omitTeamContext) return { omitTeamContext: true };
  if (scope.teamIdHeaderOverride) {
    return { teamIdHeaderOverride: scope.teamIdHeaderOverride };
  }
  return {};
}

export function flowRequestScopeCacheKey(
  scope?: FlowProjectRequestScope,
): string {
  if (!scope) return "pending";
  if (scope.omitTeamContext) return "personal";
  return scope.teamIdHeaderOverride ?? "none";
}
