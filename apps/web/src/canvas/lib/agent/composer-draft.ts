/**
 * Agent Composer three-domain draft model (docs/25 §4, S1).
 * Pure state helpers — no React. Conversation-scoped isolation.
 */

import type { CanvasSelectedNode, CanvasContextV2 } from "@canvas/lib/api/agent/types";
import type { DraftAttachment, SubmittedMessageAttachment } from "@canvas/lib/agent/message-attachments";
import { CANVAS_CONTEXT_LIMITS } from "@canvas/lib/agent/canvas-context";

export type DraftNodeContext = CanvasSelectedNode & {
  /** Composer UI only — never submitted in Create Run canvasContext. */
  localPreviewUrl?: string;
};

export type DraftSkillSelection = {
  skillId: string;
  name: string;
};

export type DraftAttachmentOrigin =
  | { kind: "manual" }
  | { kind: "selected_node"; sourceNodeId: string };

/** Extended draft attachment with client-only origin (never submitted as authority). */
export type ComposerDraftAttachment = DraftAttachment & {
  origin?: DraftAttachmentOrigin;
};

export type AgentComposerDraft = {
  conversationId: string;
  selectionRevision: number;
  nodes: DraftNodeContext[];
  attachments: ComposerDraftAttachment[];
  selectedSkill: DraftSkillSelection | null;
  /** Node ids manually removed in the current revision. */
  suppressedNodeIds: string[];
  /** Auto-attachment keys (`sourceNodeId` or `assetId`) suppressed after manual remove. */
  suppressedAutoAttachmentKeys: string[];
  /**
   * After successful send: do not re-sync nodes while canvas selection fingerprint
   * remains unchanged.
   */
  awaitNextExplicitSelection: boolean;
  selectionFingerprintAtAwait: string | null;
};

export type ComposerSubmissionBatch = {
  batchId: string;
  clientRequestId: string;
  clientMessageId: string;
  conversationId: string;
  content: string;
  /** Required Create Run canvas identity — independent of selectedNodes / canvasContext. */
  canvasId: string;
  canvasContext: CanvasContextV2 | null;
  attachments: SubmittedMessageAttachment[];
  /** Frozen Create Run V2 skillSelection (`{ skillId }` only). */
  skillSelection: { skillId: string } | null;
  /** Attachment ids frozen in this batch (for selective cleanup). */
  attachmentIds: string[];
  /** Node ids frozen in this batch (submitted as canvasContext.selectedNodes). */
  nodeIds: string[];
};

export const PENDING_COMPOSER_DRAFT_KEY = "__pending__";

export function emptyComposerDraft(conversationId: string): AgentComposerDraft {
  return {
    conversationId,
    selectionRevision: 0,
    nodes: [],
    attachments: [],
    selectedSkill: null,
    suppressedNodeIds: [],
    suppressedAutoAttachmentKeys: [],
    awaitNextExplicitSelection: false,
    selectionFingerprintAtAwait: null,
  };
}

export function selectionFingerprint(nodeIds: ReadonlyArray<string>): string {
  return [...nodeIds].map(String).sort().join("|");
}

export function getComposerDraft(
  byConversation: Record<string, AgentComposerDraft>,
  conversationId: string | null,
): AgentComposerDraft {
  const key = conversationId ?? PENDING_COMPOSER_DRAFT_KEY;
  return byConversation[key] ?? emptyComposerDraft(key);
}

export function setComposerDraft(
  byConversation: Record<string, AgentComposerDraft>,
  conversationId: string | null,
  draft: AgentComposerDraft,
): Record<string, AgentComposerDraft> {
  const key = conversationId ?? PENDING_COMPOSER_DRAFT_KEY;
  return { ...byConversation, [key]: { ...draft, conversationId: key } };
}

/**
 * Move `__pending__` draft onto a real conversation key synchronously (first-send race fix).
 */
export function adoptPendingDraftInMap(
  map: Record<string, AgentComposerDraft>,
  conversationId: string,
): Record<string, AgentComposerDraft> {
  const pending = map[PENDING_COMPOSER_DRAFT_KEY];
  if (!pending) return map;
  const existing = map[conversationId];
  const next = { ...map };
  delete next[PENDING_COMPOSER_DRAFT_KEY];
  if (!existing || (existing.selectionRevision === 0 && existing.nodes.length === 0)) {
    next[conversationId] = { ...pending, conversationId };
  } else {
    next[conversationId] = {
      ...existing,
      nodes: existing.nodes.length ? existing.nodes : pending.nodes,
      attachments:
        existing.attachments.length > 0 ? existing.attachments : pending.attachments,
      selectedSkill: existing.selectedSkill ?? pending.selectedSkill,
    };
  }
  return next;
}

export function clearComposerDraftDomain(
  draft: AgentComposerDraft,
  domains: ReadonlyArray<"nodes" | "attachments" | "skill" | "content">,
): AgentComposerDraft {
  let next = { ...draft };
  if (domains.includes("nodes")) {
    next = {
      ...next,
      nodes: [],
      suppressedNodeIds: [],
      suppressedAutoAttachmentKeys: next.suppressedAutoAttachmentKeys,
    };
  }
  if (domains.includes("attachments")) {
    next = { ...next, attachments: [] };
  }
  if (domains.includes("skill")) {
    next = { ...next, selectedSkill: null };
  }
  return next;
}

/**
 * Build Canvas Context 2.0 from frozen composer node drafts (not live RF selection).
 * Batch nodes become `selectedNodes` and later Message V2 `submittedNodes`.
 * Strips UI-only fields (e.g. localPreviewUrl) before submit.
 */
export function canvasContextFromDraftNodes(params: {
  canvasId: string;
  canvasName: string;
  nodes: DraftNodeContext[];
  capturedAt?: string;
}): CanvasContextV2 {
  const selectedNodes = params.nodes
    .slice(0, CANVAS_CONTEXT_LIMITS.maxSelectedNodes)
    .map((n) => ({
      nodeId: n.nodeId,
      nodeType: n.nodeType,
      name: n.name,
      contentSummary: n.contentSummary,
      assetRefs: n.assetRefs,
    }));
  return {
    schemaVersion: "2.0",
    canvasId: params.canvasId,
    canvasName: params.canvasName.slice(0, CANVAS_CONTEXT_LIMITS.maxCanvasNameChars),
    capturedAt: params.capturedAt ?? new Date().toISOString(),
    selectedNodes,
  };
}

export function autoAttachmentKey(params: {
  sourceNodeId: string;
  assetId: string;
}): string {
  return `${params.sourceNodeId}:${params.assetId}`;
}

/**
 * Prefer manual attachments when the same assetId appears twice.
 */
export function dedupeComposerAttachmentsPreferManual(
  items: ComposerDraftAttachment[],
): ComposerDraftAttachment[] {
  const byAsset = new Map<string, ComposerDraftAttachment>();
  const withoutAsset: ComposerDraftAttachment[] = [];
  for (const item of items) {
    if (!item.assetId) {
      withoutAsset.push(item);
      continue;
    }
    const existing = byAsset.get(item.assetId);
    if (!existing) {
      byAsset.set(item.assetId, item);
      continue;
    }
    const existingManual = !existing.origin || existing.origin.kind === "manual";
    const incomingManual = !item.origin || item.origin.kind === "manual";
    if (incomingManual && !existingManual) {
      byAsset.set(item.assetId, item);
    }
  }
  const merged = [...byAsset.values(), ...withoutAsset];
  return merged
    .sort((a, b) => a.order - b.order || a.attachmentId.localeCompare(b.attachmentId))
    .map((item, index) => ({ ...item, order: index }));
}
