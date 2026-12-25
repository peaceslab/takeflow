const pending = new Map<string, string>();
const dismissed = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeNodeFailureNotice(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getNodeFailureNoticeVersion() {
  return version;
}

export function noteNodeFailure(nodeId: string, error: string) {
  if (!nodeId || !error) return;
  if (dismissed.get(nodeId) === error) return;
  if (pending.get(nodeId) === error) return;
  pending.set(nodeId, error);
  emit();
}

export function dismissNodeFailureNotice(nodeId: string, error: string) {
  if (!nodeId) return;
  const hadPending = pending.delete(nodeId);
  const previousDismissed = dismissed.get(nodeId);
  if (error) dismissed.set(nodeId, error);
  if (hadPending || previousDismissed !== error) emit();
}

export function clearNodeFailureNotice(nodeId: string) {
  if (!nodeId) return;
  const hadPending = pending.delete(nodeId);
  const hadDismissed = dismissed.delete(nodeId);
  if (hadPending || hadDismissed) emit();
}

export function isNodeFailureNoticePending(
  nodeId: string | null | undefined,
  error: string | null | undefined,
) {
  if (!nodeId || !error) return false;
  return pending.get(nodeId) === error;
}
