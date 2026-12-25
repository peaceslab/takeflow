type TaskNode = {
  data?: {
    task_id?: unknown;
    status?: unknown;
  };
};

/** 画布上所有仍在等待或生成中的任务。完成、失败、没有 task_id 的节点不查。 */
export function listInProgressTaskIds(nodes: readonly TaskNode[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const status = node.data?.status;
    const taskId = node.data?.task_id;
    if (status !== "pending" && status !== "processing") continue;
    if (typeof taskId !== "string" || taskId.length === 0 || seen.has(taskId)) continue;
    seen.add(taskId);
    ids.push(taskId);
  }
  return ids;
}

/** 广播连着时不轮询。断开且还有进行中的任务才查。 */
export function shouldPollInProgressTasks(
  isRealtimeConnected: boolean,
  taskIds: readonly string[],
): boolean {
  return !isRealtimeConnected && taskIds.length > 0;
}

/**
 * 连接从连上变为断开，或从断开恢复时，立刻用当前名单补一次。
 * 两次都是同一状态时不查，避免重复请求。
 */
export function shouldSyncInProgressTasksOnConnectionChange(
  wasConnected: boolean,
  isConnected: boolean,
): boolean {
  return wasConnected !== isConnected;
}

const TASK_STATUS_RANK: Record<string, number> = {
  pending: 0,
  processing: 1,
  completed: 2,
  failed: 2,
};

/** 完成或失败之后，迟到的「等待中 / 生成中」不能把节点盖回去。 */
export function shouldApplyTaskStatus(current: unknown, incoming: unknown): boolean {
  if (typeof current !== "string" || typeof incoming !== "string") return true;
  const currentRank = TASK_STATUS_RANK[current];
  const incomingRank = TASK_STATUS_RANK[incoming];
  if (currentRank === undefined || incomingRank === undefined) return true;
  return incomingRank >= currentRank;
}
