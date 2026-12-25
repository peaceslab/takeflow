/**
 * Frozen Create-Run V2 submission for idempotent retries after outcome-unknown errors.
 * Keys and body are generated once; retries must POST the identical payload.
 */

import type {
  CanvasContextV2,
  CreateRunSkillSelection,
} from "@canvas/lib/api/agent/types";
import type { SubmittedMessageAttachment } from "@canvas/lib/agent/message-attachments";
import { AgentApiError } from "@canvas/lib/api/agent/errors";

export type PendingRunClientContext = {
  timezone: string;
  locale?: string;
};

export type PendingRunSubmissionPhase = "submitting" | "outcome_unknown" | "accepted";

export type PendingRunSubmission = {
  conversationId: string;
  clientRequestId: string;
  clientMessageId: string;
  content: string;
  /** Frozen top-level canvas identity — never re-read from live UI on retry. */
  canvasId: string;
  canvasContext: CanvasContextV2 | null;
  attachments: SubmittedMessageAttachment[];
  skillSelection: CreateRunSkillSelection | null;
  clientContext?: PendingRunClientContext;
  signature: string;
  phase: PendingRunSubmissionPhase;
  /** Frozen POST body used for retries — must not be rebuilt from live UI state. */
  body: Record<string, unknown>;
};

export type CreateRunSubmissionInput = {
  conversationId: string;
  clientRequestId: string;
  clientMessageId: string;
  content: string;
  /** Required Create Run canvas identity (decoupled from canvasContext). */
  canvasId: string;
  canvasContext: CanvasContextV2 | null;
  attachments: SubmittedMessageAttachment[];
  skillSelection?: CreateRunSkillSelection | null;
  clientContext?: PendingRunClientContext;
};

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortKeysDeep(record[key]);
    }
    return sorted;
  }
  return value;
}

/** Order-preserving attachment rows for Create Run signatures (reorder must change signature). */
export function attachmentsPayloadForSignature(
  attachments: SubmittedMessageAttachment[],
): unknown[] {
  return attachments.map((item) => {
    const row: Record<string, unknown> = {
      attachmentId: item.attachmentId,
      assetId: item.assetId,
      source: item.source,
      order: item.order,
    };
    if (item.requestedRole) row.requestedRole = item.requestedRole;
    if (item.source === "canvas") {
      if (item.sourceCanvasId) row.sourceCanvasId = item.sourceCanvasId;
      if (item.sourceNodeId) row.sourceNodeId = item.sourceNodeId;
    }
    return row;
  });
}

/**
 * Stable signature over Create Run V2 idempotency fields (docs/25 §4.4).
 * Uses top-level `canvasId` (never derived from canvasContext).
 * Skill current content does not participate. Object key order does not matter;
 * attachment array order and `order` fields do.
 */
export function computeRunSubmissionSignature(input: {
  conversationId: string;
  clientMessageId: string;
  content: string;
  canvasId: string;
  canvasContext: CanvasContextV2 | null;
  attachments: SubmittedMessageAttachment[];
  skillSelection?: CreateRunSkillSelection | null;
}): string {
  const selectedNodes = [...(input.canvasContext?.selectedNodes ?? [])].sort((a, b) =>
    a.nodeId.localeCompare(b.nodeId),
  );
  const attachments = [...(input.attachments ?? [])].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.attachmentId.localeCompare(b.attachmentId);
  });
  const payload = {
    conversationId: input.conversationId,
    clientMessageId: input.clientMessageId,
    content: input.content,
    canvasId: input.canvasId,
    selectedNodes,
    attachments: attachmentsPayloadForSignature(attachments),
    skillId: input.skillSelection?.skillId ?? null,
  };
  return JSON.stringify(sortKeysDeep(payload));
}

/**
 * Build Create Run V2 POST body.
 * Always includes top-level `canvasId`. `canvasContext` is omitted when null
 * (no selected nodes); never used as the sole carrier of canvas identity.
 */
export function buildCreateRunStreamBody(
  input: CreateRunSubmissionInput,
): Record<string, unknown> {
  const attachments =
    input.attachments && input.attachments.length > 0 ? input.attachments : undefined;
  const skillSelection =
    input.skillSelection === undefined ? null : input.skillSelection;
  return {
    schemaVersion: "2.0",
    clientRequestId: input.clientRequestId,
    conversationId: input.conversationId,
    message: {
      clientMessageId: input.clientMessageId,
      content: input.content,
      ...(attachments ? { attachments } : {}),
    },
    canvasId: input.canvasId,
    ...(input.canvasContext ? { canvasContext: input.canvasContext } : {}),
    skillSelection,
    ...(input.clientContext ? { clientContext: input.clientContext } : {}),
    clientCapabilities: {
      actionSchemaVersions: ["1.0"],
      contextSchemaVersions: ["2.0"],
    },
  };
}

export function createPendingRunSubmission(
  input: CreateRunSubmissionInput,
): PendingRunSubmission {
  const skillSelection = input.skillSelection ?? null;
  const signature = computeRunSubmissionSignature({
    conversationId: input.conversationId,
    clientMessageId: input.clientMessageId,
    content: input.content,
    canvasId: input.canvasId,
    canvasContext: input.canvasContext,
    attachments: input.attachments,
    skillSelection,
  });
  return {
    conversationId: input.conversationId,
    clientRequestId: input.clientRequestId,
    clientMessageId: input.clientMessageId,
    content: input.content,
    canvasId: input.canvasId,
    canvasContext: input.canvasContext,
    attachments: input.attachments.map((a) => ({ ...a })),
    skillSelection: skillSelection ? { ...skillSelection } : null,
    ...(input.clientContext ? { clientContext: { ...input.clientContext } } : {}),
    signature,
    phase: "submitting",
    body: buildCreateRunStreamBody({ ...input, skillSelection }),
  };
}

export function markPendingSubmissionOutcomeUnknown(
  pending: PendingRunSubmission,
): PendingRunSubmission {
  return { ...pending, phase: "outcome_unknown" };
}

export function markPendingSubmissionAccepted(
  pending: PendingRunSubmission,
): PendingRunSubmission {
  return { ...pending, phase: "accepted" };
}

/**
 * Definite client/server rejections where we can be sure Create Run was not accepted
 * (or was rejected before creating facts). Safe to clear freeze and allow edits.
 */
export function isDefiniteCreateRunRejection(error: unknown): boolean {
  if (!(error instanceof AgentApiError)) {
    return false;
  }
  const status = error.status;
  if (!status || status < 400 || status >= 500) {
    return false;
  }
  // 408/429 are ambiguous at the edge — treat as unknown.
  if (status === 408 || status === 429) {
    return false;
  }
  return true;
}

export function isOutcomeUnknownCreateRunError(error: unknown): boolean {
  return !isDefiniteCreateRunRejection(error);
}

export type SendAgainstPendingResult =
  | { action: "new"; signature: string }
  | { action: "retry"; pending: PendingRunSubmission }
  | {
      action: "blocked_payload_changed";
      pending: PendingRunSubmission;
      message: string;
    };

/**
 * Decide whether a send attempt should create a new frozen submission, retry the
 * frozen one, or be blocked because the user changed the payload while outcome is unknown.
 */
export function resolveSendAgainstPending(params: {
  pending: PendingRunSubmission | null;
  conversationId: string;
  signature: string;
}): SendAgainstPendingResult {
  const { pending, conversationId, signature } = params;
  if (!pending || pending.conversationId !== conversationId) {
    return { action: "new", signature };
  }
  if (pending.phase === "accepted") {
    return { action: "new", signature };
  }
  if (pending.phase === "submitting" || pending.phase === "outcome_unknown") {
    if (pending.signature === signature) {
      return { action: "retry", pending };
    }
    return {
      action: "blocked_payload_changed",
      pending,
      message: "发送结果待确认，请先重试原请求，或等待状态确认后再修改内容",
    };
  }
  return { action: "new", signature };
}
