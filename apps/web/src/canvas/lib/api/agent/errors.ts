export type AgentErrorCode =
  | "AUTH_REQUIRED"
  | "AGENT_NOT_ELIGIBLE"
  | "AGENT_NOT_ACCEPTING_NEW_RUNS"
  | "READ_ONLY_USER"
  | "NO_CANVAS_EDIT"
  | "FORBIDDEN"
  | "RESOURCE_NOT_FOUND"
  | "INVALID_SCHEMA"
  | "UNSUPPORTED_SCHEMA"
  | "CONVERSATION_MODEL_LOCKED"
  | "CONTEXT_INSUFFICIENT"
  | "MODEL_CONFLICT"
  | "MODEL_UNAVAILABLE"
  | "MODEL_PARAMETER_UNSUPPORTED"
  | "ACTION_EXPIRED"
  | "ACTION_RESULT_CONFLICT"
  | "INTERRUPT_EXPIRED"
  | "RUN_ALREADY_ACTIVE"
  | "RUN_CANCELLED"
  | "RATE_LIMITED"
  | "PROVIDER_TIMEOUT"
  | "INTERNAL_ERROR"
  | "IDEMPOTENCY_CONFLICT"
  | "NETWORK_ERROR"
  | "UNKNOWN";

export interface AgentErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId: string | null;
    retryable: boolean;
    details: unknown;
  };
}

export class AgentApiError extends Error {
  readonly code: AgentErrorCode | string;
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly details: unknown;
  readonly status: number;

  constructor(params: {
    code: string;
    message: string;
    requestId?: string | null;
    retryable?: boolean;
    details?: unknown;
    status?: number;
  }) {
    super(params.message);
    this.name = "AgentApiError";
    this.code = params.code;
    this.requestId = params.requestId ?? null;
    this.retryable = Boolean(params.retryable);
    this.details = params.details ?? null;
    this.status = params.status ?? 0;
  }
}

export function isAgentErrorEnvelope(value: unknown): value is AgentErrorEnvelope {
  if (!value || typeof value !== "object") return false;
  const err = (value as { error?: unknown }).error;
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  return typeof e.code === "string" && typeof e.message === "string";
}

export const AGENT_REQUEST_FAILED_MESSAGE = "Agent 请求失败";
export const SSE_NO_BODY_MESSAGE = "SSE 响应缺少 body";

const STATIC_AGENT_ERROR_KEYS: Record<string, string> = {
  [AGENT_REQUEST_FAILED_MESSAGE]: "errors.requestFailed",
  [SSE_NO_BODY_MESSAGE]: "errors.sseNoBody",
};

export function staticAgentErrorKey(message: string | null | undefined): string | null {
  if (!message) return null;
  return STATIC_AGENT_ERROR_KEYS[message] ?? null;
}

export function localizeStreamError(
  t: (key: string) => string,
  message: string | null | undefined,
  fallbackKey: string,
): string {
  const known = staticAgentErrorKey(message);
  if (known) return t(known);
  if (typeof message === "string" && message.trim()) return message;
  return t(fallbackKey);
}

export function parseAgentErrorBody(body: unknown, status: number): AgentApiError {
  if (isAgentErrorEnvelope(body)) {
    return new AgentApiError({
      code: body.error.code,
      message: body.error.message,
      requestId: body.error.requestId,
      retryable: body.error.retryable,
      details: body.error.details,
      status,
    });
  }
  return new AgentApiError({
    code: status === 401 ? "AUTH_REQUIRED" : "UNKNOWN",
    message: typeof body === "string" && body ? body : AGENT_REQUEST_FAILED_MESSAGE,
    status,
    retryable: status >= 500,
  });
}
