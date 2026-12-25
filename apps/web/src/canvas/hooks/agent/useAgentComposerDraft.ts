"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { v4 as uuidv4 } from "uuid";
import type { Node } from "@xyflow/react";
import type { Asset } from "@canvas/types/asset";
import {
  type AgentComposerDraft,
  type ComposerSubmissionBatch,
  type DraftSkillSelection,
  adoptPendingDraftInMap,
  getComposerDraft,
  PENDING_COMPOSER_DRAFT_KEY,
  selectionFingerprint,
  setComposerDraft,
} from "@canvas/lib/agent/composer-draft";
import {
  addManualAttachment,
  applyExplicitSelection,
  cleanupCriteriaFromBatch,
  commitSuccessfulComposerBatch,
  freezeComposerSubmissionBatch,
  removeComposerAttachment,
  shouldRemoveComposerDraftAttachment,
  removeComposerNode,
  pruneComposerNodesDeletedOnCanvas,
  setComposerSkill,
  syncOnPanelOpen,
} from "@canvas/lib/agent/composer-selection-coordinator";
import type { ComposerBatchCleanupRecord } from "@canvas/lib/agent/composer-batch-registry";
import { cleanupCriteriaFromRecord } from "@canvas/lib/agent/composer-batch-registry";
import {
  MAX_MESSAGE_ATTACHMENTS,
  canSendAttachments,
  type AttachmentMediaKind,
  type AttachmentRequestedRole,
} from "@canvas/lib/agent/message-attachments";

function draftKey(conversationId: string | null): string {
  return conversationId ?? PENDING_COMPOSER_DRAFT_KEY;
}

function mediaKindFromAsset(asset: Pick<Asset, "file_type">): AttachmentMediaKind | undefined {
  const t = (asset.file_type ?? "").toLowerCase();
  if (t === "image" || t.startsWith("image/")) return "image";
  if (t === "video" || t.startsWith("video/")) return "video";
  if (t === "audio" || t.startsWith("audio/")) return "audio";
  return undefined;
}

function mediaKindFromFile(file: File): AttachmentMediaKind | undefined {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  return undefined;
}

function revokePreview(url: string | undefined) {
  if (!url || typeof url !== "string") return;
  if (url.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
}

export type AddFromLibraryResult =
  | { ok: true }
  | { ok: false; reason: "duplicate" | "max" };

/**
 * Conversation-scoped Composer three-domain draft + selection coordinator (S1).
 */
export function useAgentComposerDraft(params: {
  conversationId: string | null;
  canvasId: string;
  canvasName: string;
  panelOpen: boolean;
  getNodes: () => Node[];
}) {
  const tAgent = useTranslations("agentUi");
  const tAgentRef = useRef(tAgent);
  useEffect(() => {
    tAgentRef.current = tAgent;
  }, [tAgent]);
  const [byConversation, setByConversation] = useState<
    Record<string, AgentComposerDraft>
  >({});
  const byConversationRef = useRef(byConversation);
  useEffect(() => {
    byConversationRef.current = byConversation;
  }, [byConversation]);
  const panelOpenRef = useRef(params.panelOpen);
  const lastFingerprintRef = useRef<string | null>(null);
  const didOpenSyncRef = useRef(false);
  const requestEpochRef = useRef(0);
  const prevConversationIdRef = useRef(params.conversationId);
  const prevCanvasIdRef = useRef(params.canvasId);
  /** Set when the send path adopts the pending draft into a freshly created conversation. */
  const adoptingPendingRef = useRef(false);

  /**
   * Switching canvas, switching conversation, or opening a new one discards every draft
   * bucket — attachments, referenced nodes and the selected skill were composed for the
   * context the user just left. Buckets are dropped rather than parked, so coming back
   * to an earlier conversation starts empty instead of resurrecting stale references.
   *
   * The panel stays mounted across both switches (canvasId is a prop, conversationId is
   * panel state), so nothing else would clear these. Declared before the panel-open sync
   * effect so the new canvas' selection is applied after the wipe, not before it.
   */
  useEffect(() => {
    const canvasChanged = prevCanvasIdRef.current !== params.canvasId;
    const conversationChanged = prevConversationIdRef.current !== params.conversationId;
    prevCanvasIdRef.current = params.canvasId;
    prevConversationIdRef.current = params.conversationId;
    if (!canvasChanged && !conversationChanged) {
      adoptingPendingRef.current = false;
      return;
    }
    // The send path creates a conversation mid-flight and adopts the pending draft into
    // it. That is not a user-initiated switch, and wiping there would drop the
    // attachments the user still needs if the send fails.
    if (conversationChanged && !canvasChanged && adoptingPendingRef.current) {
      adoptingPendingRef.current = false;
      return;
    }
    adoptingPendingRef.current = false;

    setByConversation((prevMap) => {
      if (Object.keys(prevMap).length === 0) return prevMap;
      for (const item of Object.values(prevMap)) {
        for (const attachment of item.attachments) {
          revokePreview(attachment.localPreviewUrl);
        }
      }
      return {};
    });
    requestEpochRef.current += 1;
    // Only a canvas switch re-arms the panel-open selection sync. On a conversation
    // switch the canvas selection is unchanged, so re-arming would immediately sync
    // those same nodes back into the fresh draft and undo the wipe.
    if (canvasChanged) {
      lastFingerprintRef.current = null;
      didOpenSyncRef.current = false;
    }
  }, [params.canvasId, params.conversationId]);

  const draft = useMemo(
    () => getComposerDraft(byConversation, params.conversationId),
    [byConversation, params.conversationId],
  );

  const patchDraftAtKey = useCallback(
    (key: string, updater: (prev: AgentComposerDraft) => AgentComposerDraft) => {
      setByConversation((prevMap) => {
        const prev = getComposerDraft(prevMap, key);
        const next = updater(prev);
        return setComposerDraft(prevMap, key, next);
      });
    },
    [],
  );

  const patchDraft = useCallback(
    (updater: (prev: AgentComposerDraft) => AgentComposerDraft) => {
      patchDraftAtKey(draftKey(params.conversationId), updater);
    },
    [params.conversationId, patchDraftAtKey],
  );

  // Panel open → sync current selection once per open.
  useEffect(() => {
    const wasOpen = panelOpenRef.current;
    panelOpenRef.current = params.panelOpen;
    if (!params.panelOpen) {
      didOpenSyncRef.current = false;
      lastFingerprintRef.current = null;
      return;
    }
    if (wasOpen && didOpenSyncRef.current) return;

    const selected = params.getNodes().filter((n) => n.selected);
    const fp = selectionFingerprint(selected.map((n) => String(n.id)));
    lastFingerprintRef.current = fp;
    didOpenSyncRef.current = true;
    patchDraft((prev) =>
      syncOnPanelOpen({
        draft: prev,
        selectedFlowNodes: selected,
        canvasId: params.canvasId,
      }),
    );
    // Intentionally omit `params` — only panelOpen / canvasId / getNodes drive this sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.panelOpen, params.canvasId, params.getNodes, patchDraft]);

  /** React Flow authoritative selection-change handler (no polling). */
  const notifyCanvasSelection = useCallback(
    (selectedFlowNodes: Node[]) => {
      if (!panelOpenRef.current) return;
      const fp = selectionFingerprint(selectedFlowNodes.map((n) => String(n.id)));
      if (fp === lastFingerprintRef.current) return;
      lastFingerprintRef.current = fp;
      patchDraft((prev) =>
        applyExplicitSelection({
          draft: prev,
          selectedFlowNodes,
          canvasId: params.canvasId,
        }),
      );
    },
    [params.canvasId, patchDraft],
  );

  const removeNode = useCallback(
    (nodeId: string) => {
      patchDraft((prev) => removeComposerNode(prev, nodeId));
    },
    [patchDraft],
  );

  /** Canvas deleted nodes — drop matching composer chips (even if blank-click keeps selection). */
  const notifyCanvasNodesDeleted = useCallback(
    (deletedNodes: Node[]) => {
      if (deletedNodes.length === 0) return;
      const ids = deletedNodes.map((n) => String(n.id));
      patchDraft((prev) => pruneComposerNodesDeletedOnCanvas(prev, ids));
    },
    [patchDraft],
  );

  const removeAttachment = useCallback(
    (attachmentId: string) => {
      patchDraft((prev) => {
        const target = prev.attachments.find((a) => a.attachmentId === attachmentId);
        revokePreview(target?.localPreviewUrl);
        return removeComposerAttachment(prev, attachmentId);
      });
    },
    [patchDraft],
  );

  const reorderAttachments = useCallback(
    (orderedAttachmentIds: string[]) => {
      patchDraft((prev) => {
        const byId = new Map(prev.attachments.map((a) => [a.attachmentId, a]));
        const next = [];
        for (const id of orderedAttachmentIds) {
          const item = byId.get(id);
          if (item) {
            next.push(item);
            byId.delete(id);
          }
        }
        for (const item of byId.values()) next.push(item);
        return {
          ...prev,
          attachments: next.map((item, index) => ({ ...item, order: index })),
        };
      });
    },
    [patchDraft],
  );

  const selectSkill = useCallback(
    (skill: DraftSkillSelection | null) => {
      patchDraft((prev) => setComposerSkill(prev, skill));
    },
    [patchDraft],
  );

  const addFromLibrary = useCallback(
    (
      asset: Asset,
      opts?: { requestedRole?: AttachmentRequestedRole },
      // Annotated: `result` is only reassigned inside the patchDraft callback, which
      // control-flow analysis cannot see, so inference would narrow this to `{ ok: true }`.
    ): AddFromLibraryResult => {
      let result: AddFromLibraryResult = { ok: true };
      patchDraft((prev) => {
        if (prev.attachments.some((a) => a.assetId === asset.id)) {
          result = { ok: false, reason: "duplicate" };
          return prev;
        }
        if (prev.attachments.length >= MAX_MESSAGE_ATTACHMENTS) {
          result = { ok: false, reason: "max" };
          return prev;
        }
        return addManualAttachment(prev, {
          attachmentId: uuidv4(),
          assetId: asset.id,
          source: "asset_library",
          requestedRole: opts?.requestedRole,
          order: prev.attachments.length,
          uploadStatus: "ready",
          clientOnly: true,
          localPreviewUrl: asset.oss_url,
          displayName: asset.title || asset.file_name,
          mediaKind: mediaKindFromAsset(asset),
          width: asset.width ?? undefined,
          height: asset.height ?? undefined,
          durationSeconds: asset.duration ?? undefined,
        });
      });
      return result;
    },
    [patchDraft],
  );

  const addFromUpload = useCallback(
    async (paramsUpload: {
      file: File;
      uploader: (file: File) => Promise<{
        assetId: string;
        previewUrl?: string;
        width?: number;
        height?: number;
        durationSeconds?: number;
      }>;
      requestedRole?: AttachmentRequestedRole;
    }) => {
      const attachmentId = uuidv4();
      const localPreviewUrl = URL.createObjectURL(paramsUpload.file);
      const epoch = requestEpochRef.current;
      let blocked = false;
      patchDraft((prev) => {
        if (prev.attachments.length >= MAX_MESSAGE_ATTACHMENTS) {
          blocked = true;
          return prev;
        }
        return addManualAttachment(prev, {
          attachmentId,
          source: "local_upload",
          requestedRole: paramsUpload.requestedRole,
          order: prev.attachments.length,
          uploadStatus: "uploading",
          clientOnly: true,
          localPreviewUrl,
          displayName: paramsUpload.file.name,
          mediaKind: mediaKindFromFile(paramsUpload.file),
        });
      });
      if (blocked) {
        revokePreview(localPreviewUrl);
        return { ok: false as const, reason: "max" as const };
      }
      try {
        const uploaded = await paramsUpload.uploader(paramsUpload.file);
        if (epoch !== requestEpochRef.current) {
          revokePreview(localPreviewUrl);
          return { ok: false as const, reason: "stale" as const };
        }
        patchDraft((prev) => ({
          ...prev,
          attachments: prev.attachments.map((item) => {
            if (item.attachmentId !== attachmentId) return item;
            if (uploaded.previewUrl && uploaded.previewUrl !== item.localPreviewUrl) {
              revokePreview(item.localPreviewUrl);
            }
            return {
              ...item,
              assetId: uploaded.assetId,
              uploadStatus: "ready" as const,
              localPreviewUrl: uploaded.previewUrl ?? item.localPreviewUrl,
              width: uploaded.width ?? item.width,
              height: uploaded.height ?? item.height,
              durationSeconds: uploaded.durationSeconds ?? item.durationSeconds,
              errorMessage: undefined,
            };
          }),
        }));
        return { ok: true as const, attachmentId };
      } catch (err) {
        const message = err instanceof Error ? err.message : tAgentRef.current("errors.uploadFailed");
        patchDraft((prev) => ({
          ...prev,
          attachments: prev.attachments.map((item) =>
            item.attachmentId === attachmentId
              ? { ...item, uploadStatus: "failed" as const, errorMessage: message }
              : item,
          ),
        }));
        return { ok: false as const, reason: "upload_failed" as const, message };
      }
    },
    [patchDraft],
  );

  const prepareBatch = useCallback(
    (content: string, conversationId: string): ComposerSubmissionBatch => {
      let map = byConversationRef.current;
      map = adoptPendingDraftInMap(map, conversationId);
      byConversationRef.current = map;
      setByConversation(map);

      const current = getComposerDraft(map, conversationId);
      return freezeComposerSubmissionBatch({
        draft: current,
        content,
        canvasId: params.canvasId,
        canvasName: params.canvasName,
        clientRequestId: uuidv4(),
        clientMessageId: uuidv4(),
        conversationId,
      });
    },
    [params.canvasId, params.canvasName],
  );

  const commitBatchSuccess = useCallback(
    (batch: ComposerSubmissionBatch) => {
      const cleanup = cleanupCriteriaFromBatch(batch);
      const selectedIds = params
        .getNodes()
        .filter((n) => n.selected)
        .map((n) => String(n.id));
      lastFingerprintRef.current = selectionFingerprint(selectedIds);

      setByConversation((prevMap) => {
        const map = adoptPendingDraftInMap(prevMap, batch.conversationId);
        const prev = getComposerDraft(map, batch.conversationId);
        for (const item of prev.attachments) {
          if (shouldRemoveComposerDraftAttachment(item, cleanup)) {
            revokePreview(item.localPreviewUrl);
          }
        }
        const next = commitSuccessfulComposerBatch(prev, cleanup, selectedIds);
        return setComposerDraft(map, batch.conversationId, next);
      });
    },
    [params],
  );

  const commitBatchSuccessFromRecord = useCallback(
    (record: ComposerBatchCleanupRecord) => {
      const cleanup = cleanupCriteriaFromRecord(record);
      const selectedIds = params
        .getNodes()
        .filter((n) => n.selected)
        .map((n) => String(n.id));
      lastFingerprintRef.current = selectionFingerprint(selectedIds);

      setByConversation((prevMap) => {
        const map = adoptPendingDraftInMap(prevMap, record.conversationId);
        const prev = getComposerDraft(map, record.conversationId);
        for (const item of prev.attachments) {
          if (shouldRemoveComposerDraftAttachment(item, cleanup)) {
            revokePreview(item.localPreviewUrl);
          }
        }
        const next = commitSuccessfulComposerBatch(prev, cleanup, selectedIds);
        return setComposerDraft(map, record.conversationId, next);
      });
    },
    [params],
  );

  const adoptPendingDrafts = useCallback((conversationId: string) => {
    adoptingPendingRef.current = true;
    setByConversation((prevMap) => adoptPendingDraftInMap(prevMap, conversationId));
  }, []);

  const canSend = canSendAttachments(draft.attachments);

  return {
    draft,
    nodes: draft.nodes,
    // Manual uploads/library only — selected canvas nodes stay in `nodes` strip.
    attachments: draft.attachments.filter(
      (item) => !item.origin || item.origin.kind === "manual",
    ),
    selectedSkill: draft.selectedSkill,
    canSend,
    removeNode,
    removeAttachment,
    reorderAttachments,
    selectSkill,
    addFromLibrary,
    addFromUpload,
    prepareBatch,
    commitBatchSuccess,
    commitBatchSuccessFromRecord,
    adoptPendingDrafts,
    notifyCanvasSelection,
    notifyCanvasNodesDeleted,
  };
}
