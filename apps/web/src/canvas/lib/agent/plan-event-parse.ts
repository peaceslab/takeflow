import type {
  AgentPlanStepDisplayKind,
  AgentPlanSummary,
} from "@canvas/lib/api/agent/types";

const PLAN_STATUSES = new Set([
  "planned",
  "running",
  "awaiting_input",
  "awaiting_action_result",
  "completed",
  "partially_completed",
  "failed",
  "cancelled",
]);

const STEP_STATUSES = new Set([
  "pending",
  "running",
  "awaiting_input",
  "awaiting_action_result",
  "completed",
  "failed",
  "skipped",
  "cancelled",
]);

const DISPLAY_KINDS = new Set<AgentPlanStepDisplayKind>([
  "thinking",
  "searching",
  "generating_image",
  "generating_video",
  "updating_canvas",
  "querying",
  "analyzing_media",
]);

export function parsePlanStatus(raw: unknown): string | null {
  if (typeof raw !== "string" || !PLAN_STATUSES.has(raw)) return null;
  return raw;
}

export function parseStepStatus(raw: unknown): string | null {
  if (typeof raw !== "string" || !STEP_STATUSES.has(raw)) return null;
  return raw;
}

export function parseDisplayKind(raw: unknown): AgentPlanStepDisplayKind | null {
  if (typeof raw !== "string") return null;
  if (!DISPLAY_KINDS.has(raw as AgentPlanStepDisplayKind)) return null;
  return raw as AgentPlanStepDisplayKind;
}

export function parseCurrentStepKey(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") return undefined;
  return raw;
}

/** Apply authoritative planStatus / currentStepKey from SSE onto local plan. */
export function applyAuthoritativePlanFields(
  plan: AgentPlanSummary | null,
  payload: Record<string, unknown>,
): AgentPlanSummary | null {
  const planStatus = parsePlanStatus(payload.planStatus ?? payload.status);
  const currentStepKey = parseCurrentStepKey(payload.currentStepKey);
  if (!planStatus && currentStepKey === undefined) return plan;
  if (!plan) {
    if (!planStatus) return null;
    return {
      status: planStatus,
      currentStepKey: currentStepKey === undefined ? null : currentStepKey,
      totalSteps: 0,
      steps: [],
    };
  }
  return {
    ...plan,
    status: planStatus ?? plan.status,
    currentStepKey:
      currentStepKey === undefined ? plan.currentStepKey : currentStepKey,
  };
}
