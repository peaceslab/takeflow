/**
 * Agent message draft / submitted attachment helpers (G2 Task 7).
 * Submitted payloads never treat client URL/mediaType/dimensions as authority.
 */

export const MAX_MESSAGE_ATTACHMENTS = 20;
/** Inclusive max `order` when there are up to MAX_MESSAGE_ATTACHMENTS items (0..19). */
export const MAX_ATTACHMENT_ORDER = MAX_MESSAGE_ATTACHMENTS - 1;
/** Alias aligned with Agent `MAX_MESSAGE_ATTACHMENT_ORDER`. */
export const MAX_MESSAGE_ATTACHMENT_ORDER = MAX_ATTACHMENT_ORDER;

export type AttachmentSource = "local_upload" | "asset_library" | "canvas";

export type AttachmentUploadStatus = "pending" | "uploading" | "ready" | "failed";

export type AttachmentMediaKind = "image" | "video" | "audio";

export type AttachmentRequestedRole =
  | "reference_image"
  | "first_frame"
  | "last_frame"
  | "reference_video"
  | "input_video"
  | "reference_audio";

/** Client → Agent create-run attachment (strict; no URL / media metadata authority). */
export type SubmittedMessageAttachment = {
  attachmentId: string;
  assetId: string;
  source: AttachmentSource;
  requestedRole?: AttachmentRequestedRole;
  order: number;
  sourceCanvasId?: string;
  sourceNodeId?: string;
};

/** Composer draft chip state (client-only fields never submitted as authority). */
export type DraftAttachment = {
  attachmentId: string;
  assetId?: string;
  source: AttachmentSource;
  requestedRole?: AttachmentRequestedRole;
  order: number;
  uploadStatus: AttachmentUploadStatus;
  /** Object URL or asset preview URL for UI only. */
  localPreviewUrl?: string;
  displayName?: string;
  mediaKind?: AttachmentMediaKind;
  width?: number;
  height?: number;
  durationSeconds?: number;
  sourceCanvasId?: string;
  sourceNodeId?: string;
  errorMessage?: string;
  /** Marks rows that exist only in the browser (never persisted until send). */
  clientOnly?: boolean;
};

/** Safe fields returned on historical messages via structured_content. */
export type HistoryMessageAttachment = {
  attachmentId: string;
  assetId: string;
  mediaType: AttachmentMediaKind;
  source: AttachmentSource;
  requestedRole?: string;
  order: number;
  displayName?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  /** Canvas auto-attachment: the selected node this file came from. */
  sourceNodeId?: string;
};

const FORBIDDEN_SUBMITTED_KEYS = [
  "url",
  "mediaType",
  "width",
  "height",
  "duration",
  "durationSeconds",
  "owner",
  "ownerId",
  "userId",
  "teamId",
  "provider",
  "providerId",
  "ossUrl",
  "signedUrl",
  "localPreviewUrl",
  "displayName",
  "mediaKind",
  "uploadStatus",
  "errorMessage",
  "clientOnly",
] as const;

export function normalizeDraftAttachments(
  items: DraftAttachment[],
): DraftAttachment[] {
  return [...items].sort((a, b) => a.order - b.order || a.attachmentId.localeCompare(b.attachmentId));
}

export function reindexAttachmentOrders(items: DraftAttachment[]): DraftAttachment[] {
  return normalizeDraftAttachments(items).map((item, index) => ({
    ...item,
    order: index,
  }));
}

export function canSendAttachments(items: DraftAttachment[]): boolean {
  if (items.length === 0) return true;
  if (items.length > MAX_MESSAGE_ATTACHMENTS) return false;
  return items.every((item) => item.uploadStatus === "ready" && Boolean(item.assetId));
}

export function hasBlockingAttachmentState(items: DraftAttachment[]): boolean {
  return items.some(
    (item) =>
      item.uploadStatus === "pending" ||
      item.uploadStatus === "uploading" ||
      item.uploadStatus === "failed",
  );
}

/** Deduplicate by assetId (first occurrence wins). Items without assetId are kept. */
export function dedupeDraftAttachmentsByAssetId(
  items: DraftAttachment[],
): DraftAttachment[] {
  const seen = new Set<string>();
  const out: DraftAttachment[] = [];
  for (const item of normalizeDraftAttachments(items)) {
    if (item.assetId) {
      if (seen.has(item.assetId)) continue;
      seen.add(item.assetId);
    }
    out.push(item);
  }
  return reindexAttachmentOrders(out);
}

export function clampAttachmentsToMax(items: DraftAttachment[]): {
  items: DraftAttachment[];
  truncated: boolean;
} {
  const normalized = normalizeDraftAttachments(items);
  if (normalized.length <= MAX_MESSAGE_ATTACHMENTS) {
    return { items: reindexAttachmentOrders(normalized), truncated: false };
  }
  return {
    items: reindexAttachmentOrders(normalized.slice(0, MAX_MESSAGE_ATTACHMENTS)),
    truncated: true,
  };
}

/**
 * Build the create-run attachment array.
 * Only ready rows with assetId; strips all authority / display fields.
 * Non-canvas sources never include sourceCanvasId / sourceNodeId.
 */
export function toSubmittedAttachments(
  items: DraftAttachment[],
): SubmittedMessageAttachment[] {
  const ready = normalizeDraftAttachments(items).filter(
    (item) => item.uploadStatus === "ready" && Boolean(item.assetId),
  );
  const deduped = dedupeDraftAttachmentsByAssetId(ready);
  const { items: capped } = clampAttachmentsToMax(deduped);

  return capped.map((item, index) => {
    const submitted: SubmittedMessageAttachment = {
      attachmentId: item.attachmentId,
      assetId: item.assetId as string,
      source: item.source,
      order: index,
    };
    if (item.requestedRole) submitted.requestedRole = item.requestedRole;
    if (item.source === "canvas") {
      if (!item.sourceCanvasId || !item.sourceNodeId) {
        throw new Error("canvas attachments require sourceCanvasId and sourceNodeId");
      }
      submitted.sourceCanvasId = item.sourceCanvasId;
      submitted.sourceNodeId = item.sourceNodeId;
    }
    assertNoSubmittedAuthority(submitted);
    return submitted;
  });
}

export function assertNoSubmittedAuthority(
  attachment: Record<string, unknown>,
): void {
  for (const key of FORBIDDEN_SUBMITTED_KEYS) {
    if (Object.prototype.hasOwnProperty.call(attachment, key)) {
      throw new Error(`submitted attachment must not include authority field: ${key}`);
    }
  }
}

/** Sorted-key JSON for idempotency comparison. Canvas fields only when source=canvas. */
export function canonicalizeSubmittedAttachments(
  attachments: SubmittedMessageAttachment[],
): string {
  const normalized = [...attachments]
    .map((item) => {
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
    })
    .sort((a, b) =>
      String(a.attachmentId).localeCompare(String(b.attachmentId)),
    );

  return JSON.stringify(normalized, (_key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(value as Record<string, unknown>).sort()) {
        sorted[k] = (value as Record<string, unknown>)[k];
      }
      return sorted;
    }
    return value;
  });
}

export function submittedAttachmentsEqual(
  left: SubmittedMessageAttachment[],
  right: SubmittedMessageAttachment[],
): boolean {
  return canonicalizeSubmittedAttachments(left) === canonicalizeSubmittedAttachments(right);
}

/** Session map helpers: drafts are keyed by conversationId (or a pending sentinel). */
export function getDraftsForConversation(
  byConversation: Record<string, DraftAttachment[]>,
  conversationId: string | null,
): DraftAttachment[] {
  if (!conversationId) return [];
  return normalizeDraftAttachments(byConversation[conversationId] ?? []);
}

export function setDraftsForConversation(
  byConversation: Record<string, DraftAttachment[]>,
  conversationId: string | null,
  drafts: DraftAttachment[],
): Record<string, DraftAttachment[]> {
  if (!conversationId) return byConversation;
  const next = { ...byConversation };
  if (drafts.length === 0) {
    delete next[conversationId];
  } else {
    next[conversationId] = reindexAttachmentOrders(drafts);
  }
  return next;
}

export function clearDraftsForConversation(
  byConversation: Record<string, DraftAttachment[]>,
  conversationId: string | null,
): Record<string, DraftAttachment[]> {
  if (!conversationId) return byConversation;
  const next = { ...byConversation };
  delete next[conversationId];
  return next;
}

/** Drafts before the first conversation is created. */
export const PENDING_ATTACHMENT_DRAFT_KEY = "__pending__";

export type AttachmentSubmissionBatch = {
  /** Scope that held drafts when the batch was prepared (`__pending__` or conversationId). */
  draftScopeKey: string;
  /** Conversation id at prepare time (null when still pending). */
  conversationIdAtPrepare: string | null;
  /** Frozen attachment ids for this send attempt. */
  attachmentIds: string[];
  /** Normalized create-run attachments for this send attempt. */
  submitted: SubmittedMessageAttachment[];
};

/**
 * Freeze the current ready attachments for one send attempt.
 * Does not mutate drafts.
 */
export function prepareAttachmentSubmission(params: {
  conversationId: string | null;
  drafts: DraftAttachment[];
}): AttachmentSubmissionBatch {
  const draftScopeKey = params.conversationId ?? PENDING_ATTACHMENT_DRAFT_KEY;
  const submitted = toSubmittedAttachments(params.drafts);
  return {
    draftScopeKey,
    conversationIdAtPrepare: params.conversationId,
    attachmentIds: submitted.map((item) => item.attachmentId),
    submitted,
  };
}

/**
 * Merge `__pending__` drafts into a formal conversation without revoking blob URLs.
 * Idempotent: second call is a no-op when pending is empty.
 * Dedupes by assetId (conversation drafts win for conflicts), preserves relative order.
 */
export function adoptPendingDraftsIntoConversation(
  byConversation: Record<string, DraftAttachment[]>,
  conversationId: string,
): Record<string, DraftAttachment[]> {
  if (!conversationId) return byConversation;
  const pending = getDraftsForConversation(byConversation, PENDING_ATTACHMENT_DRAFT_KEY);
  if (pending.length === 0) {
    return byConversation;
  }
  const existing = getDraftsForConversation(byConversation, conversationId);
  const existingAssetIds = new Set(
    existing.map((item) => item.assetId).filter((id): id is string => Boolean(id)),
  );
  const pendingToAdd = pending.filter((item) => {
    if (!item.assetId) return true;
    return !existingAssetIds.has(item.assetId);
  });
  let next = clearDraftsForConversation(byConversation, PENDING_ATTACHMENT_DRAFT_KEY);
  next = setDraftsForConversation(next, conversationId, [...existing, ...pendingToAdd]);
  return next;
}

/**
 * Remove only the attachment ids from a successful submission batch.
 * Revokes blob preview URLs for removed rows only.
 * Leaves attachments added during the in-flight send untouched.
 */
export function commitSuccessfulAttachmentSubmission(
  byConversation: Record<string, DraftAttachment[]>,
  params: {
    conversationId: string;
    attachmentIds: ReadonlyArray<string>;
    revokePreviewUrl?: (url: string | undefined) => void;
  },
): Record<string, DraftAttachment[]> {
  if (!params.conversationId || params.attachmentIds.length === 0) {
    return byConversation;
  }
  const removeSet = new Set(params.attachmentIds);
  const current = getDraftsForConversation(byConversation, params.conversationId);
  const kept: DraftAttachment[] = [];
  for (const item of current) {
    if (removeSet.has(item.attachmentId)) {
      params.revokePreviewUrl?.(item.localPreviewUrl);
      continue;
    }
    kept.push(item);
  }
  return setDraftsForConversation(byConversation, params.conversationId, kept);
}

/**
 * Pure helpers for send lifecycle tests / callers.
 * Success → empty list; failure → keep previous drafts unchanged.
 * Prefer commitSuccessfulAttachmentSubmission for production sends.
 */
export function draftsAfterSendAttempt(
  drafts: DraftAttachment[],
  outcome: "success" | "failure",
): DraftAttachment[] {
  if (outcome === "success") return [];
  return normalizeDraftAttachments(drafts);
}

export function parseHistoryAttachments(
  structuredContent: unknown,
): HistoryMessageAttachment[] {
  if (!structuredContent || typeof structuredContent !== "object") return [];
  const record = structuredContent as Record<string, unknown>;
  const raw = record.attachments;
  if (!Array.isArray(raw)) return [];

  const out: HistoryMessageAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const attachmentId = typeof row.attachmentId === "string" ? row.attachmentId : null;
    const assetId = typeof row.assetId === "string" ? row.assetId : null;
    const mediaType = row.mediaType;
    const source = row.source;
    const order = typeof row.order === "number" ? row.order : out.length;
    if (!attachmentId || !assetId) continue;
    if (mediaType !== "image" && mediaType !== "video" && mediaType !== "audio") continue;
    if (source !== "local_upload" && source !== "asset_library" && source !== "canvas") {
      continue;
    }
    out.push({
      attachmentId,
      assetId,
      mediaType,
      source,
      order,
      ...(typeof row.requestedRole === "string" ? { requestedRole: row.requestedRole } : {}),
      ...(typeof row.displayName === "string" ? { displayName: row.displayName } : {}),
      ...(typeof row.width === "number" ? { width: row.width } : {}),
      ...(typeof row.height === "number" ? { height: row.height } : {}),
      ...(typeof row.durationSeconds === "number"
        ? { durationSeconds: row.durationSeconds }
        : {}),
      ...(source === "canvas" && typeof row.sourceNodeId === "string" && row.sourceNodeId
        ? { sourceNodeId: row.sourceNodeId }
        : {}),
    });
  }

  const confirmedRaw = record.confirmedGenerationMedia;
  if (confirmedRaw && typeof confirmedRaw === "object") {
    const confirmed = confirmedRaw as Record<string, unknown>;
    const rolesRaw = confirmed.attachmentRoles;
    if (Array.isArray(rolesRaw)) {
      const roleByAttachmentId = new Map<string, string>();
      for (const roleItem of rolesRaw) {
        if (!roleItem || typeof roleItem !== "object") continue;
        const roleRow = roleItem as Record<string, unknown>;
        const attachmentId =
          typeof roleRow.attachmentId === "string" ? roleRow.attachmentId : null;
        const role = typeof roleRow.role === "string" ? roleRow.role : null;
        if (attachmentId && role) {
          roleByAttachmentId.set(attachmentId, role);
        }
      }
      for (const attachment of out) {
        const confirmedRole = roleByAttachmentId.get(attachment.attachmentId);
        if (confirmedRole) {
          attachment.requestedRole = confirmedRole;
        }
      }
    }
  }

  return out.sort((a, b) => a.order - b.order);
}

export function historyAttachmentSummaryLabel(
  attachment: HistoryMessageAttachment,
): string {
  const name = attachment.displayName?.trim() || attachment.mediaType;
  if (attachment.mediaType === "audio" && typeof attachment.durationSeconds === "number") {
    return `${name} · ${Math.round(attachment.durationSeconds)}s`;
  }
  if (
    (attachment.mediaType === "image" || attachment.mediaType === "video") &&
    typeof attachment.width === "number" &&
    typeof attachment.height === "number"
  ) {
    return `${name} · ${attachment.width}×${attachment.height}`;
  }
  return name;
}

/** Prefer manual origin when deduping the same assetId (composer auto vs manual). */
export function attachmentOriginIsManual(
  origin: { kind: string } | undefined,
): boolean {
  return !origin || origin.kind === "manual";
}

/** Message V2 submitted node summary (history display only). */
export type HistorySubmittedNode = {
  nodeId: string;
  nodeType: "text" | "image" | "video" | "audio" | "unknown";
  name: string;
  contentSummary: string;
};

/** Message V2 skillSelection display (`{ skillId, name }` only). */
export type HistorySkillSelection = {
  skillId: string;
  name: string;
};

const NODE_TYPES = new Set(["text", "image", "video", "audio", "unknown"]);

export type HistoryMessageResource = {
  kind: "image" | "video" | "audio" | "asset" | "node" | "artifact";
  role: string;
  status: "pending" | "ready" | "failed" | "removed";
  artifactId?: string | null;
  assetId?: string | null;
  generationTaskId?: string | null;
  nodeId?: string | null;
};

const RESOURCE_KINDS = new Set(["image", "video", "audio", "asset", "node", "artifact"]);
const RESOURCE_STATUSES = new Set(["pending", "ready", "failed", "removed"]);

/**
 * Parse Message V2 `submittedNodes` from structured_content.
 * Never falls back to live Composer / canvas selection.
 */
export function parseHistorySubmittedNodes(
  structuredContent: unknown,
): HistorySubmittedNode[] {
  if (!structuredContent || typeof structuredContent !== "object") return [];
  const raw = (structuredContent as Record<string, unknown>).submittedNodes;
  if (!Array.isArray(raw)) return [];
  const out: HistorySubmittedNode[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const nodeId = typeof row.nodeId === "string" ? row.nodeId : null;
    const nodeType = typeof row.nodeType === "string" ? row.nodeType : null;
    const name = typeof row.name === "string" ? row.name : null;
    const contentSummary =
      typeof row.contentSummary === "string" ? row.contentSummary : "";
    if (!nodeId || !nodeType || !NODE_TYPES.has(nodeType) || name == null) continue;
    out.push({
      nodeId,
      nodeType: nodeType as HistorySubmittedNode["nodeType"],
      name,
      contentSummary,
    });
  }
  return out;
}

type UserBubbleNode = {
  nodeId: string;
  previewUrl?: string;
};

type UserBubbleAttachment = {
  source?: string;
  sourceNodeId?: string;
  previewUrl?: string;
};

/**
 * A clicked canvas image is stored twice: as a submitted node and as a canvas
 * attachment of that same node. Show the attachment once. The node thumb has no
 * preview after history reload and would render as an empty icon beside it.
 * A node preview, when still in memory, is copied onto that attachment.
 */
export function presentUserMessageMedia<
  N extends UserBubbleNode,
  A extends UserBubbleAttachment,
>(input: { nodes: readonly N[]; attachments: readonly A[] }): {
  nodes: N[];
  attachments: A[];
} {
  const previewByNodeId = new Map<string, string>();
  for (const node of input.nodes) {
    const preview = node.previewUrl?.trim();
    if (preview) previewByNodeId.set(node.nodeId, preview);
  }

  const coveredNodeIds = new Set<string>();
  const attachments = input.attachments.map((attachment) => {
    if (attachment.source !== "canvas" || !attachment.sourceNodeId) return attachment;
    coveredNodeIds.add(attachment.sourceNodeId);
    if (attachment.previewUrl?.trim()) return attachment;
    const preview = previewByNodeId.get(attachment.sourceNodeId);
    if (!preview) return attachment;
    return { ...attachment, previewUrl: preview };
  });

  return {
    nodes: input.nodes.filter((node) => !coveredNodeIds.has(node.nodeId)),
    attachments,
  };
}

/**
 * Parse Message V2 `skillSelection` from structured_content.
 * Never falls back to active / Composer draft skill.
 */
export function parseHistorySkillSelection(
  structuredContent: unknown,
): HistorySkillSelection | null {
  if (!structuredContent || typeof structuredContent !== "object") return null;
  const raw = (structuredContent as Record<string, unknown>).skillSelection;
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const skillId = typeof row.skillId === "string" ? row.skillId : null;
  const name = typeof row.name === "string" ? row.name : null;
  if (!skillId || !name) return null;
  return { skillId, name };
}

export function parseHistoryResources(
  structuredContent: unknown,
): HistoryMessageResource[] {
  if (!structuredContent || typeof structuredContent !== "object") return [];
  const raw = (structuredContent as Record<string, unknown>).resources;
  if (!Array.isArray(raw)) return [];
  const out: HistoryMessageResource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const kind = typeof row.kind === "string" ? row.kind : null;
    const role = typeof row.role === "string" ? row.role : null;
    const status = typeof row.status === "string" ? row.status : null;
    if (!kind || !RESOURCE_KINDS.has(kind) || !role || !status || !RESOURCE_STATUSES.has(status)) {
      continue;
    }
    out.push({
      kind: kind as HistoryMessageResource["kind"],
      role,
      status: status as HistoryMessageResource["status"],
      artifactId: typeof row.artifactId === "string" ? row.artifactId : null,
      assetId: typeof row.assetId === "string" ? row.assetId : null,
      generationTaskId: typeof row.generationTaskId === "string" ? row.generationTaskId : null,
      nodeId: typeof row.nodeId === "string" ? row.nodeId : null,
    });
  }
  return out;
}

