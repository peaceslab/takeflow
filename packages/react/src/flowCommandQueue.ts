import {
  isFlowMutationCommand,
  isFlowOperationCommand,
  type FlowCommandBatchRequest,
  type FlowCommandBatchResponse,
  type FlowMutationCommand,
  type FlowOperationCommand,
} from "./batch.js";
import {
  isPersistedCanvasCommand,
  type PersistedCanvasCommand,
} from "./commands.js";
const createUuid = () => crypto.randomUUID();
type FlowProjectRequestScope = {
  teamIdHeaderOverride?: string;
  omitTeamContext?: boolean;
};

export interface FlowCommandQueueStatus {
  projectId: string | null;
  pendingCount: number;
  draining: boolean;
  error: Error | null;
}

export type FlowMutationSubmitter = (
  projectId: string,
  body: FlowCommandBatchRequest<FlowMutationCommand>,
  scope?: FlowProjectRequestScope,
) => Promise<FlowCommandBatchResponse>;

export type FlowOperationSubmitter = (
  projectId: string,
  body: FlowCommandBatchRequest<FlowOperationCommand>,
  scope?: FlowProjectRequestScope,
) => Promise<FlowCommandBatchResponse>;

export interface CreateFlowCommandQueueOptions {
  submitMutations: FlowMutationSubmitter;
  submitOperations: FlowOperationSubmitter;
  debounceMs?: number;
  schedule?: (callback: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  createBatchId?: () => string;
  projectId?: string | null;
  requestScope?: FlowProjectRequestScope;
  onStatusChange?: (status: FlowCommandQueueStatus) => void;
}

export interface FlowCommandQueue {
  enqueue(command: PersistedCanvasCommand): void;
  dropPending(commandIds: readonly string[]): void;
  /** 返回真正被丢掉的 commandId：为空说明这些 Create 已经提交成功，本地不能再回滚。 */
  dropPendingForCreatedNodes(nodeIds: readonly string[]): string[];
  /** 最近一次 drain 里已经提交成功的命令（含中途失败前的前缀）。 */
  getLastFlushed(): PersistedCanvasCommand[];
  flush(): Promise<void>;
  resetProject(nextProjectId: string): void;
  switchProject(nextProjectId: string): Promise<void>;
  getStatus(): FlowCommandQueueStatus;
}

const DEFAULT_DEBOUNCE_MS = 500;

/** 与后端 FLOW_COMMAND_BATCH_MAX_SIZE 对齐：超出上限的批次会被 DTO 直接拒掉。 */
const MAX_BATCH_SIZE = 500;

/** 尚未作为成功结果留在画布上的 Create/Edge：失败回滚时从队列丢掉，不自动重放。 */
export function commandIdsForUnappliedCreates(
  commands: readonly PersistedCanvasCommand[],
  createdNodeIds: readonly string[],
): string[] {
  if (createdNodeIds.length === 0) return [];
  const nodeIds = new Set(createdNodeIds);
  const commandIds: string[] = [];
  for (const command of commands) {
    if (command.type === "create_node" && nodeIds.has(command.node.id)) {
      commandIds.push(command.commandId);
      continue;
    }
    if (
      command.type === "create_edge" &&
      (nodeIds.has(command.edge.source) || nodeIds.has(command.edge.target))
    ) {
      commandIds.push(command.commandId);
    }
  }
  return commandIds;
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export function createFlowCommandQueue(
  options: CreateFlowCommandQueueOptions,
): FlowCommandQueue {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const schedule =
    options.schedule ?? ((callback, ms) => setTimeout(callback, ms));
  const cancel =
    options.cancel ??
    ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const createBatchId = options.createBatchId ?? createUuid;
  const requestScope = options.requestScope;

  let projectId: string | null = options.projectId ?? null;
  let error: Error | null = null;
  let draining = false;
  let debounceHandle: unknown = null;
  let inflightFlush: Promise<void> | null = null;
  const pending: PersistedCanvasCommand[] = [];
  let inFlight: PersistedCanvasCommand[] = [];
  let lastFlushed: PersistedCanvasCommand[] = [];

  function notify(): void {
    options.onStatusChange?.({
      projectId,
      pendingCount: pending.length + inFlight.length,
      draining,
      error,
    });
  }

  function cancelDebounce(): void {
    if (debounceHandle == null) return;
    cancel(debounceHandle);
    debounceHandle = null;
  }

  function scheduleDebounce(): void {
    if (error || draining) return;
    cancelDebounce();
    debounceHandle = schedule(() => {
      debounceHandle = null;
      // 失败已记在 status.error 上，这里只是避免 unhandled rejection
      flush().catch(() => {});
    }, debounceMs);
  }

  function takeNextBatch(): PersistedCanvasCommand[] {
    const first = pending[0];
    if (!first) return [];
    if (isFlowMutationCommand(first)) {
      const batch: PersistedCanvasCommand[] = [];
      while (
        pending[0] &&
        isFlowMutationCommand(pending[0]) &&
        batch.length < MAX_BATCH_SIZE
      ) {
        batch.push(pending.shift()!);
      }
      return batch;
    }
    return [pending.shift()!];
  }

  async function submitBatch(batch: PersistedCanvasCommand[]): Promise<void> {
    if (batch.length === 0) return;
    if (!projectId) {
      throw new Error("Cannot drain command queue without a projectId");
    }
    for (const command of batch) {
      if (command.projectId !== projectId) {
        throw new Error(
          `Cannot submit command for project ${command.projectId} on queue for ${projectId}`,
        );
      }
    }

    const body = {
      batchId: createBatchId(),
      commands: batch,
    };

    if (batch.every(isFlowMutationCommand)) {
      await options.submitMutations(
        projectId,
        body as FlowCommandBatchRequest<FlowMutationCommand>,
        requestScope,
      );
      return;
    }
    if (batch.every(isFlowOperationCommand)) {
      await options.submitOperations(
        projectId,
        body as FlowCommandBatchRequest<FlowOperationCommand>,
        requestScope,
      );
      return;
    }
    throw new Error(
      "Cannot mix mutation and operation commands in one HTTP request",
    );
  }

  async function drainAll(): Promise<void> {
    draining = true;
    lastFlushed = [];
    notify();
    try {
      while (pending.length > 0) {
        const batch = takeNextBatch();
        inFlight = batch;
        notify();
        try {
          await submitBatch(batch);
          lastFlushed.push(...batch);
          inFlight = [];
          notify();
        } catch (cause) {
          pending.unshift(...batch);
          inFlight = [];
          error = toError(cause);
          notify();
          throw error;
        }
      }
      error = null;
    } finally {
      draining = false;
      notify();
      if (pending.length > 0 && !error) {
        scheduleDebounce();
      }
    }
  }

  function enqueue(command: PersistedCanvasCommand): void {
    if (!isPersistedCanvasCommand(command)) {
      const type = (command as { type?: string }).type ?? "unknown";
      throw new Error(`local event ${type} cannot enter the command queue`);
    }
    if (!projectId) {
      projectId = command.projectId;
    } else if (command.projectId !== projectId) {
      throw new Error(
        `Cannot enqueue command for project ${command.projectId} onto queue for project ${projectId}`,
      );
    }
    pending.push(command);
    notify();
    scheduleDebounce();
  }

  function dropPending(commandIds: readonly string[]): void {
    if (commandIds.length === 0) return;
    const ids = new Set(commandIds);
    let removed = false;
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      if (ids.has(pending[index]!.commandId)) {
        pending.splice(index, 1);
        removed = true;
      }
    }
    const keptInFlight = inFlight.filter(
      (command) => !ids.has(command.commandId),
    );
    if (keptInFlight.length !== inFlight.length) {
      inFlight = keptInFlight;
      removed = true;
    }
    if (!removed) return;
    if (pending.length === 0 && inFlight.length === 0) {
      error = null;
    }
    notify();
  }

  function dropPendingForCreatedNodes(nodeIds: readonly string[]): string[] {
    const commandIds = commandIdsForUnappliedCreates(
      [...pending, ...inFlight],
      nodeIds,
    );
    dropPending(commandIds);
    return commandIds;
  }

  function getLastFlushed(): PersistedCanvasCommand[] {
    return [...lastFlushed];
  }

  function flush(): Promise<void> {
    cancelDebounce();
    if (inflightFlush) return inflightFlush;
    if (pending.length === 0 && inFlight.length === 0) {
      lastFlushed = [];
      return Promise.resolve();
    }
    inflightFlush = drainAll().finally(() => {
      inflightFlush = null;
    });
    return inflightFlush;
  }

  function resetProject(nextProjectId: string): void {
    if (pending.length > 0 || draining || inFlight.length > 0) {
      throw new Error("Cannot reset project while command queue is not empty");
    }
    projectId = nextProjectId;
    error = null;
    notify();
  }

  async function switchProject(nextProjectId: string): Promise<void> {
    await flush();
    if (error) {
      throw error;
    }
    resetProject(nextProjectId);
  }

  function getStatus(): FlowCommandQueueStatus {
    return {
      projectId,
      pendingCount: pending.length + inFlight.length,
      draining,
      error,
    };
  }

  return {
    enqueue,
    dropPending,
    dropPendingForCreatedNodes,
    getLastFlushed,
    flush,
    resetProject,
    switchProject,
    getStatus,
  };
}
