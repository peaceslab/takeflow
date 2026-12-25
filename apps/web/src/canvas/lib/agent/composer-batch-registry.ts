/**
 * Persist Composer batch cleanup identity by clientRequestId (S1).
 * Survives refresh / conversation switch so outcome-unknown retry cleans the original batch only.
 */

import * as z from "zod";
import type { ComposerSubmissionBatch } from "@canvas/lib/agent/composer-draft";
import type {
  CreateRunSendOutcome,
  CreateRunSendResult,
} from "@canvas/lib/agent/create-run-send-outcome";
import {
  cleanupCriteriaFromBatch,
  type ComposerBatchCleanupCriteria,
} from "@canvas/lib/agent/composer-selection-coordinator";

export const COMPOSER_BATCH_CLEANUP_RECORD_VERSION = 2 as const;

const autoAttachmentIdentitySchema = z
  .object({
    sourceNodeId: z.string().min(1),
    assetId: z.string().min(1),
  })
  .strict();

const skillSelectionSchema = z
  .object({
    skillId: z.string().uuid(),
  })
  .strict();

export const composerBatchCleanupRecordSchema = z
  .object({
    version: z.literal(COMPOSER_BATCH_CLEANUP_RECORD_VERSION),
    clientRequestId: z.string().uuid(),
    conversationId: z.string().uuid(),
    manualAttachmentIds: z.array(z.string().uuid()),
    autoAttachmentIdentities: z.array(autoAttachmentIdentitySchema),
    nodeIds: z.array(z.string().min(1)),
    skillSelection: skillSelectionSchema.nullable(),
  })
  .strict();

export type ComposerAutoAttachmentIdentity = z.infer<typeof autoAttachmentIdentitySchema>;

export type ComposerBatchCleanupRecord = z.infer<typeof composerBatchCleanupRecordSchema>;

export type ComposerBatchCleanupStore = Record<string, unknown>;

const SESSION_STORAGE_KEY = "agent:composer-batch-cleanup:v2";

/**
 * Strict runtime validation — corrupted, extra fields, or unsupported versions return null.
 */
export function parseComposerBatchCleanupRecord(
  raw: unknown,
): ComposerBatchCleanupRecord | null {
  const result = composerBatchCleanupRecordSchema.safeParse(raw);
  return result.success ? result.data : null;
}

export function cleanupCriteriaFromRecord(
  record: ComposerBatchCleanupRecord,
): ComposerBatchCleanupCriteria {
  return {
    manualAttachmentIds: [...record.manualAttachmentIds],
    autoAttachmentIdentities: record.autoAttachmentIdentities.map((item) => ({ ...item })),
    nodeIds: [...record.nodeIds],
    skillSelection: record.skillSelection ? { ...record.skillSelection } : null,
  };
}

export function toComposerBatchCleanupRecord(
  batch: ComposerSubmissionBatch,
): ComposerBatchCleanupRecord {
  const criteria = cleanupCriteriaFromBatch(batch);
  return {
    version: COMPOSER_BATCH_CLEANUP_RECORD_VERSION,
    clientRequestId: batch.clientRequestId,
    conversationId: batch.conversationId,
    manualAttachmentIds: [...criteria.manualAttachmentIds],
    autoAttachmentIdentities: criteria.autoAttachmentIdentities.map((item) => ({ ...item })),
    nodeIds: [...criteria.nodeIds],
    skillSelection: criteria.skillSelection ? { ...criteria.skillSelection } : null,
  };
}

export function saveCleanupToStore(
  store: ComposerBatchCleanupStore,
  batch: ComposerSubmissionBatch,
): ComposerBatchCleanupStore {
  const record = toComposerBatchCleanupRecord(batch);
  return { ...store, [record.clientRequestId]: record };
}

export function loadCleanupFromStore(
  store: ComposerBatchCleanupStore,
  clientRequestId: string,
): ComposerBatchCleanupRecord | null {
  return parseComposerBatchCleanupRecord(store[clientRequestId]);
}

export function clearCleanupFromStore(
  store: ComposerBatchCleanupStore,
  clientRequestId: string,
): ComposerBatchCleanupStore {
  if (store[clientRequestId] === undefined) return store;
  const next = { ...store };
  delete next[clientRequestId];
  return next;
}

/**
 * Pure policy: derive next store from authoritative send outcome (no React state).
 */
export function applyCleanupRecordPolicyForSendOutcome(
  store: ComposerBatchCleanupStore,
  clientRequestId: string,
  outcome: CreateRunSendOutcome,
): ComposerBatchCleanupStore {
  if (outcome === "outcome_unknown") return store;
  return clearCleanupFromStore(store, clientRequestId);
}

export type PersistedCleanupSendAttemptCompletion =
  | { kind: "structured"; result: CreateRunSendResult }
  | { kind: "interrupted"; enteredOutcomeUnknown: boolean };

/**
 * Resolve cleanup store after sendMessage returns or throws.
 * Only touches `persistedClientRequestId` — never removes unrelated outcome-unknown records.
 */
export function resolvePersistedCleanupAfterSendAttempt(
  store: ComposerBatchCleanupStore,
  persistedClientRequestId: string,
  completion: PersistedCleanupSendAttemptCompletion,
): ComposerBatchCleanupStore {
  if (completion.kind === "structured") {
    return applyCleanupRecordPolicyForSendOutcome(
      store,
      persistedClientRequestId,
      completion.result.outcome,
    );
  }
  if (completion.enteredOutcomeUnknown) {
    return store;
  }
  return clearCleanupFromStore(store, persistedClientRequestId);
}

function sanitizeSessionStore(raw: ComposerBatchCleanupStore): ComposerBatchCleanupStore {
  const next: ComposerBatchCleanupStore = {};
  for (const [key, value] of Object.entries(raw)) {
    const parsed = parseComposerBatchCleanupRecord(value);
    if (parsed && parsed.clientRequestId === key) {
      next[key] = parsed;
    }
  }
  return next;
}

function readSessionStore(): ComposerBatchCleanupStore {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ComposerBatchCleanupStore;
    if (!parsed || typeof parsed !== "object") return {};
    return sanitizeSessionStore(parsed);
  } catch {
    return {};
  }
}

function writeSessionStore(store: ComposerBatchCleanupStore): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sanitizeSessionStore(store)));
  } catch {
    /* ignore quota / private mode */
  }
}

export function persistComposerBatchCleanup(batch: ComposerSubmissionBatch): void {
  writeSessionStore(saveCleanupToStore(readSessionStore(), batch));
}

export function readComposerBatchCleanup(
  clientRequestId: string,
): ComposerBatchCleanupRecord | null {
  const store = readSessionStore();
  const parsed = parseComposerBatchCleanupRecord(store[clientRequestId]);
  if (!parsed) {
    if (store[clientRequestId] !== undefined) {
      writeSessionStore(clearCleanupFromStore(store, clientRequestId));
    }
    return null;
  }
  return parsed;
}

export function removeComposerBatchCleanup(clientRequestId: string): void {
  writeSessionStore(clearCleanupFromStore(readSessionStore(), clientRequestId));
}

/** Read store entry without purging invalid rows (for tests). */
export function peekCleanupFromStore(
  store: ComposerBatchCleanupStore,
  clientRequestId: string,
): unknown {
  return store[clientRequestId];
}
