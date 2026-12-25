/**
 * Composer selection coordinator (docs/25 §4.2–4.3).
 * Distinguishes explicit canvas selection from ordinary re-renders via revision + fingerprint.
 */

import { v4 as uuidv4 } from "uuid";
import type { Node } from "@xyflow/react";
import {
  CANVAS_CONTEXT_LIMITS,
  collectCanvasContext,
} from "@canvas/lib/agent/canvas-context";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import type {
  AgentComposerDraft,
  ComposerDraftAttachment,
  ComposerSubmissionBatch,
  DraftNodeContext,
  DraftSkillSelection,
} from "@canvas/lib/agent/composer-draft";
import {
  autoAttachmentKey,
  canvasContextFromDraftNodes,
  dedupeComposerAttachmentsPreferManual,
  emptyComposerDraft,
  selectionFingerprint,
} from "@canvas/lib/agent/composer-draft";
import {
  MAX_MESSAGE_ATTACHMENTS,
  toSubmittedAttachments,
  type DraftAttachment,
} from "@canvas/lib/agent/message-attachments";

function mediaKindFromNodeType(
  nodeType: DraftNodeContext["nodeType"],
): ComposerDraftAttachment["mediaKind"] {
  if (nodeType === "image") return "image";
  if (nodeType === "video") return "video";
  if (nodeType === "audio") return "audio";
  return undefined;
}

function authoritativeAssetIdFromNode(node: Node): string | null {
  const data = (node.data ?? {}) as Record<string, unknown>;
  if (typeof data.assetId === "string" && /^[0-9a-f-]{36}$/i.test(data.assetId)) {
    return data.assetId;
  }
  const media = parseMediaObjects(
    typeof data.result === "string" ? data.result : undefined,
  );
  const fromResult = media[0]?.assetId;
  if (typeof fromResult === "string" && /^[0-9a-f-]{36}$/i.test(fromResult)) {
    return fromResult;
  }
  return null;
}

function previewUrlFromNode(node: Node): string | undefined {
  const data = (node.data ?? {}) as Record<string, unknown>;
  const media = parseMediaObjects(
    typeof data.result === "string" ? data.result : undefined,
  );
  const url = media[0]?.url;
  return typeof url === "string" ? url : undefined;
}

export function draftNodesFromFlowNodes(nodes: Node[]): DraftNodeContext[] {
  const context = collectCanvasContext({
    canvasId: "00000000-0000-4000-8000-000000000000",
    canvasName: "tmp",
    nodes: nodes.map((n) => ({ ...n, selected: true })),
  });
  const flowById = new Map(nodes.map((n) => [String(n.id), n]));
  return context.selectedNodes.map((summary) => {
    const flowNode = flowById.get(summary.nodeId);
    const localPreviewUrl = flowNode ? previewUrlFromNode(flowNode) : undefined;
    return localPreviewUrl ? { ...summary, localPreviewUrl } : { ...summary };
  });
}

function buildAutoAttachment(params: {
  node: Node;
  draftNode: DraftNodeContext;
  canvasId: string;
  assetId: string;
  order: number;
}): ComposerDraftAttachment {
  return {
    attachmentId: uuidv4(),
    assetId: params.assetId,
    source: "canvas",
    order: params.order,
    uploadStatus: "ready",
    clientOnly: true,
    sourceCanvasId: params.canvasId,
    sourceNodeId: params.draftNode.nodeId,
    displayName: params.draftNode.name,
    mediaKind: mediaKindFromNodeType(params.draftNode.nodeType),
    localPreviewUrl: previewUrlFromNode(params.node),
    origin: { kind: "selected_node", sourceNodeId: params.draftNode.nodeId },
  };
}

/**
 * Apply an explicit canvas selection event (panel open or real selection change).
 * Ordinary re-renders with the same fingerprint must not call this.
 *
 * Non-empty canvas selection **replaces** draft nodes and rebuilds image/video
 * auto attachments (for Create Run freeze / signature / cleanup).
 * Empty canvas selection keeps existing chips + autos.
 * AttachmentStrip UI should filter to manual-only so autos are not duplicated.
 */
export function applyExplicitSelection(params: {
  draft: AgentComposerDraft;
  selectedFlowNodes: Node[];
  canvasId: string;
}): AgentComposerDraft {
  const selected = params.selectedFlowNodes.slice(
    0,
    CANVAS_CONTEXT_LIMITS.maxSelectedNodes,
  );
  const fingerprint = selectionFingerprint(selected.map((n) => String(n.id)));

  if (params.draft.awaitNextExplicitSelection) {
    if (
      params.draft.selectionFingerprintAtAwait != null &&
      fingerprint === params.draft.selectionFingerprintAtAwait
    ) {
      return params.draft;
    }
  }

  // Click blank: keep composer nodes + autos; only clear await gate.
  if (selected.length === 0) {
    return {
      ...params.draft,
      awaitNextExplicitSelection: false,
      selectionFingerprintAtAwait: null,
    };
  }

  const draftNodes = draftNodesFromFlowNodes(selected);
  const selectedIds = new Set(draftNodes.map((n) => n.nodeId));

  const suppressedNodeIds = params.draft.suppressedNodeIds.filter(
    (id) => !selectedIds.has(id),
  );
  // New explicit selection may re-create auto attachments for selected nodes.
  const suppressedAuto = new Set(
    params.draft.suppressedAutoAttachmentKeys.filter((key) => {
      const nodeId = key.split(":")[0] ?? key;
      return !selectedIds.has(nodeId);
    }),
  );

  const nodes = draftNodes.filter((n) => !suppressedNodeIds.includes(n.nodeId));
  const nodeIdSet = new Set(nodes.map((n) => n.nodeId));

  // Keep manual attachments; drop auto attachments whose node left the selection.
  let attachments = params.draft.attachments.filter((item) => {
    if (!item.origin || item.origin.kind === "manual") return true;
    return nodeIdSet.has(item.origin.sourceNodeId);
  });

  const flowById = new Map(selected.map((n) => [String(n.id), n]));
  for (const draftNode of nodes) {
    if (draftNode.nodeType !== "image" && draftNode.nodeType !== "video") {
      continue;
    }
    const flowNode = flowById.get(draftNode.nodeId);
    if (!flowNode) continue;
    const assetId = authoritativeAssetIdFromNode(flowNode);
    if (!assetId) continue;

    const key = autoAttachmentKey({
      sourceNodeId: draftNode.nodeId,
      assetId,
    });
    if (suppressedAuto.has(key) || suppressedAuto.has(draftNode.nodeId)) {
      continue;
    }
    const hasManual = attachments.some(
      (a) =>
        a.assetId === assetId && (!a.origin || a.origin.kind === "manual"),
    );
    if (hasManual) continue;
    const hasAuto = attachments.some(
      (a) =>
        a.origin?.kind === "selected_node" &&
        a.origin.sourceNodeId === draftNode.nodeId &&
        a.assetId === assetId,
    );
    if (hasAuto) continue;
    if (attachments.length >= MAX_MESSAGE_ATTACHMENTS) break;

    attachments = [
      ...attachments,
      buildAutoAttachment({
        node: flowNode,
        draftNode,
        canvasId: params.canvasId,
        assetId,
        order: attachments.length,
      }),
    ];
  }

  attachments = dedupeComposerAttachmentsPreferManual(attachments);

  return {
    ...params.draft,
    selectionRevision: params.draft.selectionRevision + 1,
    nodes,
    attachments,
    suppressedNodeIds,
    suppressedAutoAttachmentKeys: [...suppressedAuto],
    awaitNextExplicitSelection: false,
    selectionFingerprintAtAwait: null,
  };
}

/** Panel open: force a new revision from the current canvas selection. */
export function syncOnPanelOpen(params: {
  draft: AgentComposerDraft;
  selectedFlowNodes: Node[];
  canvasId: string;
}): AgentComposerDraft {
  // Opening always counts as explicit; clear await gate first.
  const base: AgentComposerDraft = {
    ...params.draft,
    awaitNextExplicitSelection: false,
    selectionFingerprintAtAwait: null,
  };
  return applyExplicitSelection({
    draft: base,
    selectedFlowNodes: params.selectedFlowNodes,
    canvasId: params.canvasId,
  });
}

export function removeComposerNode(
  draft: AgentComposerDraft,
  nodeId: string,
): AgentComposerDraft {
  const removedAutos = draft.attachments.filter(
    (a) =>
      a.origin?.kind === "selected_node" && a.origin.sourceNodeId === nodeId,
  );
  let suppressedAutoAttachmentKeys = [...draft.suppressedAutoAttachmentKeys];
  for (const auto of removedAutos) {
    if (!auto.assetId) continue;
    const key = autoAttachmentKey({
      sourceNodeId: nodeId,
      assetId: auto.assetId,
    });
    if (!suppressedAutoAttachmentKeys.includes(key)) {
      suppressedAutoAttachmentKeys = [...suppressedAutoAttachmentKeys, key];
    }
  }

  return {
    ...draft,
    nodes: draft.nodes.filter((n) => n.nodeId !== nodeId),
    attachments: draft.attachments
      .filter(
        (a) =>
          !(
            a.origin?.kind === "selected_node" &&
            a.origin.sourceNodeId === nodeId
          ),
      )
      .map((item, index) => ({ ...item, order: index })),
    suppressedNodeIds: draft.suppressedNodeIds.includes(nodeId)
      ? draft.suppressedNodeIds
      : [...draft.suppressedNodeIds, nodeId],
    suppressedAutoAttachmentKeys,
  };
}

/**
 * Canvas node deleted — drop matching composer chips and selected_node autos.
 * Does not suppress: a later selection of a restored/new node with the same id can re-add.
 */
export function pruneComposerNodesDeletedOnCanvas(
  draft: AgentComposerDraft,
  deletedNodeIds: ReadonlyArray<string>,
): AgentComposerDraft {
  if (deletedNodeIds.length === 0) return draft;
  const deleted = new Set(deletedNodeIds.map(String));
  const nodes = draft.nodes.filter((n) => !deleted.has(n.nodeId));
  const attachments = draft.attachments
    .filter((a) => {
      if (a.origin?.kind === "selected_node") {
        return !deleted.has(a.origin.sourceNodeId);
      }
      if (a.sourceNodeId && deleted.has(a.sourceNodeId)) {
        return a.origin?.kind === "manual";
      }
      return true;
    })
    .map((item, index) => ({ ...item, order: index }));

  return {
    ...draft,
    nodes,
    attachments,
    suppressedNodeIds: draft.suppressedNodeIds.filter((id) => !deleted.has(id)),
    suppressedAutoAttachmentKeys: draft.suppressedAutoAttachmentKeys.filter(
      (key) => {
        const nodeId = key.split(":")[0] ?? key;
        return !deleted.has(nodeId);
      },
    ),
  };
}

export function removeComposerAttachment(
  draft: AgentComposerDraft,
  attachmentId: string,
): AgentComposerDraft {
  const target = draft.attachments.find((a) => a.attachmentId === attachmentId);
  const nextAttachments = draft.attachments
    .filter((a) => a.attachmentId !== attachmentId)
    .map((item, index) => ({ ...item, order: index }));

  let suppressedAutoAttachmentKeys = draft.suppressedAutoAttachmentKeys;
  if (target?.origin?.kind === "selected_node" && target.assetId) {
    const key = autoAttachmentKey({
      sourceNodeId: target.origin.sourceNodeId,
      assetId: target.assetId,
    });
    if (!suppressedAutoAttachmentKeys.includes(key)) {
      suppressedAutoAttachmentKeys = [...suppressedAutoAttachmentKeys, key];
    }
  }

  return {
    ...draft,
    attachments: nextAttachments,
    suppressedAutoAttachmentKeys,
  };
}

export function setComposerSkill(
  draft: AgentComposerDraft,
  skill: DraftSkillSelection | null,
): AgentComposerDraft {
  return { ...draft, selectedSkill: skill };
}

export function addManualAttachment(
  draft: AgentComposerDraft,
  attachment: DraftAttachment,
): AgentComposerDraft {
  const row: ComposerDraftAttachment = {
    ...attachment,
    origin: { kind: "manual" },
  };
  return {
    ...draft,
    attachments: dedupeComposerAttachmentsPreferManual([
      ...draft.attachments,
      row,
    ]),
  };
}

/**
 * Same-revision re-render sync: never re-add suppressed nodes; no revision bump.
 * Used only when fingerprint is unchanged (guards callers).
 */
export function applySameRevisionRerender(draft: AgentComposerDraft): AgentComposerDraft {
  return draft;
}

export function markAwaitNextExplicitSelection(
  draft: AgentComposerDraft,
  currentSelectedNodeIds: ReadonlyArray<string>,
): AgentComposerDraft {
  return {
    ...draft,
    awaitNextExplicitSelection: true,
    selectionFingerprintAtAwait: selectionFingerprint(currentSelectedNodeIds),
  };
}

export function freezeComposerSubmissionBatch(params: {
  draft: AgentComposerDraft;
  content: string;
  canvasId: string;
  canvasName: string;
  clientRequestId: string;
  clientMessageId: string;
  conversationId: string;
}): ComposerSubmissionBatch {
  const canvasContext =
    params.draft.nodes.length > 0
      ? canvasContextFromDraftNodes({
          canvasId: params.canvasId,
          canvasName: params.canvasName,
          nodes: params.draft.nodes,
        })
      : null;
  const submitted = toSubmittedAttachments(params.draft.attachments);
  return {
    batchId: uuidv4(),
    clientRequestId: params.clientRequestId,
    clientMessageId: params.clientMessageId,
    conversationId: params.conversationId,
    content: params.content,
    canvasId: params.canvasId,
    canvasContext,
    attachments: submitted,
    skillSelection: params.draft.selectedSkill
      ? { skillId: params.draft.selectedSkill.skillId }
      : null,
    attachmentIds: submitted.map((a) => a.attachmentId),
    nodeIds: params.draft.nodes.map((n) => n.nodeId),
  };
}

export type ComposerAutoAttachmentIdentity = {
  sourceNodeId: string;
  assetId: string;
};

export type ComposerBatchCleanupCriteria = {
  manualAttachmentIds: string[];
  autoAttachmentIdentities: ComposerAutoAttachmentIdentity[];
  nodeIds: string[];
  skillSelection: { skillId: string } | null;
};

/** Derive cleanup criteria from a frozen batch (manual id + auto stable identity + node ids). */
export function cleanupCriteriaFromBatch(
  batch: ComposerSubmissionBatch,
): ComposerBatchCleanupCriteria {
  const manualAttachmentIds: string[] = [];
  const autoAttachmentIdentities: ComposerAutoAttachmentIdentity[] = [];
  for (const attachment of batch.attachments) {
    if (attachment.source === "canvas" && attachment.sourceNodeId) {
      autoAttachmentIdentities.push({
        sourceNodeId: attachment.sourceNodeId,
        assetId: attachment.assetId,
      });
    } else {
      manualAttachmentIds.push(attachment.attachmentId);
    }
  }
  return {
    manualAttachmentIds,
    autoAttachmentIdentities,
    nodeIds: [...batch.nodeIds],
    skillSelection: batch.skillSelection ? { ...batch.skillSelection } : null,
  };
}

function autoIdentityKey(sourceNodeId: string, assetId: string): string {
  return autoAttachmentKey({ sourceNodeId, assetId });
}

function draftAttachmentAutoIdentity(
  attachment: ComposerDraftAttachment,
): ComposerAutoAttachmentIdentity | null {
  const sourceNodeId =
    attachment.origin?.kind === "selected_node"
      ? attachment.origin.sourceNodeId
      : attachment.sourceNodeId;
  if (!sourceNodeId || !attachment.assetId) return null;
  return { sourceNodeId, assetId: attachment.assetId };
}

/** Whether a draft attachment belongs to the frozen batch cleanup set. */
export function shouldRemoveComposerDraftAttachment(
  attachment: ComposerDraftAttachment,
  cleanup: ComposerBatchCleanupCriteria,
): boolean {
  if (cleanup.manualAttachmentIds.includes(attachment.attachmentId)) {
    return true;
  }
  const identity = draftAttachmentAutoIdentity(attachment);
  if (!identity) return false;
  const key = autoIdentityKey(identity.sourceNodeId, identity.assetId);
  return cleanup.autoAttachmentIdentities.some(
    (item) => autoIdentityKey(item.sourceNodeId, item.assetId) === key,
  );
}

/**
 * Successful Create Run cleanup: remove only batch items; keep drafts added after freeze.
 * Manual attachments match by attachmentId; auto attachments by sourceNodeId + assetId.
 */
export function commitSuccessfulComposerBatch(
  draft: AgentComposerDraft,
  cleanup: ComposerBatchCleanupCriteria,
  currentSelectedNodeIds: ReadonlyArray<string>,
): AgentComposerDraft {
  const removeNodes = new Set(cleanup.nodeIds);
  const next: AgentComposerDraft = {
    ...draft,
    nodes: draft.nodes.filter((n) => !removeNodes.has(n.nodeId)),
    attachments: draft.attachments
      .filter((a) => !shouldRemoveComposerDraftAttachment(a, cleanup))
      .map((item, index) => ({ ...item, order: index })),
    selectedSkill:
      cleanup.skillSelection &&
      draft.selectedSkill?.skillId === cleanup.skillSelection.skillId
        ? null
        : draft.selectedSkill,
    suppressedNodeIds: [],
  };
  return markAwaitNextExplicitSelection(next, currentSelectedNodeIds);
}

export function isolateComposerDraftsOnConversationSwitch(
  byConversation: Record<string, AgentComposerDraft>,
  fromId: string | null,
  toId: string | null,
): Record<string, AgentComposerDraft> {
  // Drafts stay keyed by conversation; switching only ensures target exists.
  if (!toId) return byConversation;
  if (byConversation[toId]) return byConversation;
  return {
    ...byConversation,
    [toId]: emptyComposerDraft(toId),
  };
}
