import type { GroupRunCreditPart } from "@canvas/lib/flow/groupRunCredits";

export type GroupRunSubmitOutcome =
  | { status: "submitted" }
  | { status: "skipped" }
  | { status: "insufficient-credits" }
  | { status: "failed" };

export type GroupRunLiveDraft = {
  toolBusy: boolean;
  canSubmit: boolean;
  estimate: GroupRunCreditPart;
  submit: () => Promise<GroupRunSubmitOutcome>;
};

const drafts = new Map<string, GroupRunLiveDraft>();
const commitListeners = new Set<(nodeId: string) => void>();

export function registerGroupRunLiveDraft(nodeId: string, draft: GroupRunLiveDraft) {
  drafts.set(nodeId, draft);
}

export function unregisterGroupRunLiveDraft(nodeId: string) {
  drafts.delete(nodeId);
}

export function readGroupRunLiveDraft(nodeId: string): GroupRunLiveDraft | undefined {
  return drafts.get(nodeId);
}

export function subscribeGroupRunDraftCommit(listener: (nodeId: string) => void) {
  commitListeners.add(listener);
  return () => {
    commitListeners.delete(listener);
  };
}

export function notifyGroupRunDraftCommit(nodeId: string) {
  for (const listener of commitListeners) listener(nodeId);
}

/** 只等目标节点的下一次渲染。其它节点的刷新不能提前结束等待。 */
export function waitForGroupRunDraftCommit(nodeId: string, timeoutMs = 50): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = () => {};
    const finish = () => {
      if (settled) return;
      settled = true;
      unsubscribe();
      clearTimeout(timer);
      resolve();
    };
    unsubscribe = subscribeGroupRunDraftCommit((id) => {
      if (id === nodeId) finish();
    });
    const timer = setTimeout(finish, timeoutMs);
  });
}

/**
 * 有前置连线时，先等节点组件根据最新 store 再渲染一次。
 * 否则调度会读到上游完成前的 canSubmit，把下游误判成跳过。
 */
export async function prepareGroupRunDraft(
  nodeId: string,
  options: { hasIncomingEdge: boolean; wait: () => Promise<void> },
): Promise<GroupRunLiveDraft | undefined> {
  let draft = readGroupRunLiveDraft(nodeId);
  if (draft?.toolBusy) return draft;
  if (!draft || options.hasIncomingEdge) {
    await options.wait();
    draft = readGroupRunLiveDraft(nodeId);
  }
  if (draft?.toolBusy) return draft;
  if (!draft || !draft.canSubmit) {
    await options.wait();
    draft = readGroupRunLiveDraft(nodeId);
  }
  return draft;
}

export function outcomeFromGenerateError(error: unknown): GroupRunSubmitOutcome {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("积分不足")) return { status: "insufficient-credits" };
  return { status: "failed" };
}
