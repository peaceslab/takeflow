import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import { flowRequestFetchOpts } from "@canvas/lib/flow/flowProjectRequestScope";

/** 与分镜等 API 一致：团队画布带 `teamIdHeaderOverride`，个人画布 `omitTeamContext` */
export function workflowSnippetFetchOpts(scope?: CanvasRequestScope) {
  return flowRequestFetchOpts(scope);
}
