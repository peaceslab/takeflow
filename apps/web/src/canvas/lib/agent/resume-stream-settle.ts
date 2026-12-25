import {
  isLiveAgentRunStatus,
  type AgentRunUiStatus,
} from "@canvas/lib/agent/run-stream-state";

export type ResumeStreamSettleAction = "abort_stream" | "keep_listening";

/**
 * After Interrupt Resume HTTP returns, GET Run is authority.
 * Parallel SSE opened before Loop final_text must not keep 「思考中」 if the Run is already terminal.
 */
export function settleResumeStreamAfterSnapshot(
  runStatus: AgentRunUiStatus,
): ResumeStreamSettleAction {
  return isLiveAgentRunStatus(runStatus) ? "keep_listening" : "abort_stream";
}

/**
 * Option resume (确认提交 / 取消 / 接受部分) is locked per interrupt.
 * A successful confirm stores that interrupt id so a double click cannot send a second key.
 * The next card in the same conversation has a new interrupt id and must not stay locked.
 */
export function isOptionResumeLocked(
  lockedInterruptId: string | null,
  interruptId: string,
): boolean {
  return lockedInterruptId === interruptId;
}
