import type {
  AgentPlanStepDisplayKind,
  AgentPlanSummary,
} from "@canvas/lib/api/agent/types";
import type { AgentRunUiStatus } from "@canvas/lib/agent/run-stream-state";

export type AgentWaitIndicatorKind = "thinking" | "asking" | null;

const WAIT_ZH: Record<string, string> = {
  "wait.searching": "检索中...",
  "wait.prepareImage": "准备生成图片...",
  "wait.generateImage": "生成图片中...",
  "wait.prepareVideo": "准备生成视频...",
  "wait.generateVideo": "生成视频中...",
  "wait.updatingCanvas": "更新画布中...",
  "wait.querying": "查询中...",
  "wait.analyzing": "分析图片中...",
  "wait.thinking": "思考中...",
  "wait.asking": "询问中",
  "wait.cancelling": "正在取消...",
  "wait.executing": "执行中...",
};

/**
 * Plan displayKind → agentUi wait key.
 * - execute: provider / action is actually in flight (awaiting_action_result)
 * - prepare: step has started but may still ask parameters or wait for confirm (running)
 */
export function planDisplayLabelKey(
  kind: AgentPlanStepDisplayKind | null | undefined,
  options?: { phase?: "prepare" | "execute" },
): string | null {
  const phase = options?.phase ?? "execute";
  switch (kind) {
    case "searching":
      return "wait.searching";
    case "generating_image":
      return phase === "prepare" ? "wait.prepareImage" : "wait.generateImage";
    case "generating_video":
      return phase === "prepare" ? "wait.prepareVideo" : "wait.generateVideo";
    case "updating_canvas":
      return "wait.updatingCanvas";
    case "querying":
      return "wait.querying";
    case "analyzing_media":
      return "wait.analyzing";
    case "thinking":
      return "wait.thinking";
    default:
      return null;
  }
}

/** Chinese fallback kept for callers that do not have a translator. */
export function labelForPlanDisplayKind(
  kind: AgentPlanStepDisplayKind | null | undefined,
  options?: { phase?: "prepare" | "execute" },
): string | null {
  const key = planDisplayLabelKey(kind, options);
  return key ? WAIT_ZH[key] ?? null : null;
}

export function currentPlanDisplayKind(
  plan: AgentPlanSummary | null | undefined,
): AgentPlanStepDisplayKind | null {
  if (!plan || !plan.steps?.length) return null;
  const current =
    (plan.currentStepKey
      ? plan.steps.find((s) => s.key === plan.currentStepKey)
      : null) ??
    plan.steps.find((s) =>
      ["running", "awaiting_input", "awaiting_action_result"].includes(String(s.status)),
    ) ??
    null;
  return current?.displayKind ?? null;
}

/**
 * Map run UI status (+ streaming / plan) to the inline wait indicator.
 * - thinking: Agent is working / waiting to answer
 * - asking: waiting for the user (confirmation / interrupt)
 * - suppressThinking: pending-action panel is visible and idle — do not fake "执行中"
 */
export function resolveAgentWaitIndicator(params: {
  runStatus: AgentRunUiStatus;
  streamingText?: string;
  plan?: AgentPlanSummary | null;
  suppressThinking?: boolean;
}): AgentWaitIndicatorKind {
  const { runStatus, streamingText, suppressThinking } = params;
  if (runStatus === "awaiting_input") return "asking";
  if (runStatus === "cancelling") return "thinking";
  if (runStatus === "running") {
    // Once tokens arrive, the streaming bubble is the primary signal.
    if (streamingText && streamingText.trim().length > 0) return null;
    return "thinking";
  }
  if (runStatus === "awaiting_action_result") {
    if (suppressThinking) return null;
    return "thinking";
  }
  return null;
}

export function resolveAgentWaitLabelKey(params: {
  runStatus: AgentRunUiStatus;
  streamingText?: string;
  plan?: AgentPlanSummary | null;
  suppressThinking?: boolean;
}): string | null {
  const kind = resolveAgentWaitIndicator(params);
  if (kind === "asking") return "wait.asking";
  if (kind !== "thinking") return null;
  if (params.runStatus === "cancelling") return "wait.cancelling";
  const displayKind = currentPlanDisplayKind(params.plan);
  if (params.runStatus === "awaiting_action_result") {
    return planDisplayLabelKey(displayKind, { phase: "execute" }) ?? "wait.executing";
  }
  // running: step may still open parameter / confirm interrupts — do not claim "generating".
  return planDisplayLabelKey(displayKind, { phase: "prepare" }) ?? "wait.thinking";
}

/** Chinese fallback kept for callers that do not have a translator. */
export function resolveAgentWaitLabel(params: {
  runStatus: AgentRunUiStatus;
  streamingText?: string;
  plan?: AgentPlanSummary | null;
  suppressThinking?: boolean;
}): string | null {
  const key = resolveAgentWaitLabelKey(params);
  return key ? WAIT_ZH[key] ?? null : null;
}
