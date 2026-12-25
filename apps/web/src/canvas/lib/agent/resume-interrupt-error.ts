export type ResumeInterruptFailureKind =
  | "expired"
  | "already_consumed"
  | "already_closed"
  | "in_flight"
  | "retryable";

export type ResumeInterruptFailureInput = {
  code?: string;
  message?: string;
  status?: number;
};

/**
 * Resume only accepts a pending interrupt. After cancel / orphan cleanup the
 * row may already be cancelled, and a refresh can still show the sticky form.
 * Treat that as "already finished", not a retryable confirm error.
 */
export function classifyResumeInterruptFailure(
  err: ResumeInterruptFailureInput,
): ResumeInterruptFailureKind {
  const code = err.code ?? "";
  const message = err.message ?? "";
  const status = typeof err.status === "number" ? err.status : 0;

  if (code === "INTERRUPT_EXPIRED" || /Interrupt\s*已过期/i.test(message)) {
    return "expired";
  }
  if (
    code === "RUN_CANCELLED" ||
    /状态不可 Resume:\s*(cancelled|expired)/i.test(message) ||
    /Run 已终态，不能 Resume/i.test(message)
  ) {
    return "already_closed";
  }
  if (
    code === "IDEMPOTENCY_CONFLICT" ||
    /状态不可 Resume:\s*consumed/i.test(message) ||
    /已由不同的 resumeIdempotencyKey/i.test(message)
  ) {
    return "already_consumed";
  }
  if (
    status >= 500 ||
    status === 408 ||
    status === 504 ||
    code === "INTERNAL_ERROR" ||
    code === "UNKNOWN" ||
    /timeout|timed out|Internal Server Error|ECONNRESET|network/i.test(message)
  ) {
    return "in_flight";
  }
  return "retryable";
}
