"use client";

import { useLayoutEffect, useEffect, useRef } from "react";
import {
  notifyGroupRunDraftCommit,
  readGroupRunLiveDraft,
  registerGroupRunLiveDraft,
  unregisterGroupRunLiveDraft,
  type GroupRunLiveDraft,
} from "@canvas/lib/flow/groupRunLiveDraft";

export function useRegisterGroupRunDraft(nodeId: string, draft: GroupRunLiveDraft) {
  const draftRef = useRef(draft);
  useLayoutEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    registerGroupRunLiveDraft(nodeId, {
      get toolBusy() {
        return draftRef.current.toolBusy;
      },
      get canSubmit() {
        return draftRef.current.canSubmit;
      },
      get estimate() {
        return draftRef.current.estimate;
      },
      submit: () => draftRef.current.submit(),
    });
    return () => unregisterGroupRunLiveDraft(nodeId);
  }, [nodeId]);

  useEffect(() => {
    notifyGroupRunDraftCommit(nodeId);
  });
}

export function useGroupRunNodeLocked(nodeId: string, blockedNodeIds: readonly string[] | undefined) {
  return Boolean(blockedNodeIds?.includes(nodeId));
}

export { readGroupRunLiveDraft };
