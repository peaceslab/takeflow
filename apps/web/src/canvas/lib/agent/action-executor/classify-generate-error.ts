import { isServerApiError, type ServerApiError } from "@canvas/lib/api/fetch";

export type GenerateErrorClassification = {
  kind: "definite_failure" | "unknown_outcome";
  code: string;
  message: string;
  retryable: boolean;
  httpStatus?: number | null;
};

const NON_RETRYABLE_CODES = new Set([
  "INVALID_PAYLOAD",
  "MODEL_MISSING",
  "MODEL_UNSUPPORTED",
  "PERMISSION_DENIED",
  "FORBIDDEN",
  "UNAUTHORIZED",
  "INSUFFICIENT_CREDITS",
  "BALANCE_INSUFFICIENT",
  "VALIDATION_ERROR",
  "BAD_REQUEST",
]);

/**
 * Classify generateImage failures without relying on message text alone.
 * Prefer ServerApiError.kind / httpStatus / businessCode.
 */
export function classifyGenerateImageError(err: unknown): GenerateErrorClassification {
  if (isServerApiError(err)) {
    return classifyServerApiError(err);
  }

  // Pre-request / local validation thrown as plain Error with known codes
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code: unknown }).code ?? "");
    if (NON_RETRYABLE_CODES.has(code) || code.endsWith("_INVALID")) {
      return {
        kind: "definite_failure",
        code: code || "DEFINITE_FAILURE",
        message: err instanceof Error ? err.message : String(err),
        retryable: false,
      };
    }
  }

  // Unknown plain errors after a possible in-flight request → treat as unknown
  return {
    kind: "unknown_outcome",
    code: "RESULT_UNKNOWN",
    message:
      err instanceof Error
        ? `生成结果未知：${err.message}`
        : "生成结果未知，请查询结果",
    retryable: false,
  };
}

function classifyServerApiError(err: ServerApiError): GenerateErrorClassification {
  if (err.kind === "timeout" || err.kind === "network" || err.kind === "parse") {
    return {
      kind: "unknown_outcome",
      code:
        err.kind === "timeout"
          ? "REQUEST_TIMEOUT"
          : err.kind === "network"
            ? "NETWORK_ERROR"
            : "RESPONSE_PARSE_ERROR",
      message: err.message,
      retryable: false,
      httpStatus: err.httpStatus,
    };
  }

  if (err.kind === "aborted") {
    return {
      kind: "unknown_outcome",
      code: "REQUEST_ABORTED",
      message: err.message,
      retryable: false,
      httpStatus: err.httpStatus,
    };
  }

  const status = err.httpStatus;
  const business = err.businessCode != null ? String(err.businessCode) : "";

  // Explicit 4xx / business rejection: task was not accepted as created for retry-as-unknown.
  if (typeof status === "number" && status >= 400 && status < 500) {
    const code =
      status === 401 || status === 403
        ? "PERMISSION_DENIED"
        : status === 402
          ? "INSUFFICIENT_CREDITS"
          : status === 400 || status === 422
            ? "VALIDATION_ERROR"
            : "CLIENT_ERROR";
    return {
      kind: "definite_failure",
      code: business && business !== "200" ? `BIZ_${business}` : code,
      message: err.message,
      retryable: isHttpFailureRetryable(status, code),
      httpStatus: status,
    };
  }

  // 5xx: server may have accepted — treat as unknown
  if (typeof status === "number" && status >= 500) {
    return {
      kind: "unknown_outcome",
      code: "SERVER_ERROR",
      message: err.message,
      retryable: false,
      httpStatus: status,
    };
  }

  return {
    kind: "unknown_outcome",
    code: "RESULT_UNKNOWN",
    message: err.message,
    retryable: false,
    httpStatus: status,
  };
}

function isHttpFailureRetryable(status: number, code: string): boolean {
  if (status === 401 || status === 403 || status === 402) return false;
  if (status === 400 || status === 422) return false;
  if (NON_RETRYABLE_CODES.has(code)) return false;
  // 404/409 etc. — usually not worth auto-retry as new generation
  if (status === 404 || status === 409) return false;
  return status === 429; // rate limit may be retryable later
}

/** Whether a failed Action outcome should expose UI retry. */
export function isActionFailureRetryable(error?: {
  code?: string;
  retryable?: boolean;
} | null): boolean {
  if (!error) return true;
  if (typeof error.retryable === "boolean") return error.retryable;
  const code = error.code ?? "";
  if (code === "RESULT_UNKNOWN" || code === "REQUEST_TIMEOUT" || code === "NETWORK_ERROR") {
    return false;
  }
  if (NON_RETRYABLE_CODES.has(code)) return false;
  if (code.startsWith("BIZ_")) return false;
  if (code === "PERMISSION_DENIED" || code === "VALIDATION_ERROR") return false;
  if (code === "PROTOCOL_RESERVE" || code === "HANDLER_NOT_WIRED") return false;
  if (code === "CANVAS_MISMATCH" || code === "CONFIRMATION_REQUIRED") return false;
  return true;
}
