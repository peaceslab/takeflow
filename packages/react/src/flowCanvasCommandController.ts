import type { Edge, Node } from "@xyflow/react";

import { isFlowOperationCommand } from "./batch.js";
import type {
  CanvasAction,
  FlowCanvasEdge,
  FlowCanvasNode,
  FlowChildPatch,
  FlowEdgePatch,
  FlowNodePatch,
  FlowRegroupGroup,
  PersistedCanvasCommand,
} from "./commands.js";
import {
  invertCanvasCommand,
  type InvertCanvasCommandPriorState,
} from "./flowCommandInverse.js";
import {
  applyCanvasCommand,
  type FlowCanvasState,
} from "./flowCommandReducer.js";
import type { FlowCommandQueue } from "./flowCommandQueue.js";
import { isLocalCanvasEvent, isPersistedCanvasCommand } from "./commands.js";
import { snapshotNodeData } from "./node-snapshot.js";

export interface CommandHistoryEntry {
  command: PersistedCanvasCommand;
  /** 一次撤销要一起撤回的多条命令。缺省时撤销/重做只看 command。 */
  commands?: PersistedCanvasCommand[];
  inverse: PersistedCanvasCommand[];
}

export interface FlowCanvasCommandControllerStatus {
  isSaving: boolean;
  saveError: Error | null;
}

export interface CreateFlowCanvasCommandControllerOptions {
  queue: FlowCommandQueue;
  getState: () => FlowCanvasState;
  setState: (next: FlowCanvasState) => void;
  getEnabled?: () => boolean;
}

export interface DispatchCommandOptions {
  /** 写回已展示的草稿/卸载 flush：落库但不单独占一层 Ctrl+Z */
  skipHistory?: boolean;
  /**
   * 交互开始前的节点快照，只用于算逆命令。
   * 拖拽/缩放期间 React Flow 已经把新位置写进本地 nodes，
   * 到 dragStop 再取当前状态当 prior，逆命令就会退化成原地不动的空撤销。
   */
  priorNodes?: Node[];
}

export interface FlowCanvasCommandController {
  dispatchCommand(action: CanvasAction, options?: DispatchCommandOptions): void;
  /** 多条命令落库，但只占一层撤销。单条时与 dispatchCommand 相同。 */
  dispatchCommands(
    actions: readonly CanvasAction[],
    options?: DispatchCommandOptions,
  ): void;
  submitOperation(command: PersistedCanvasCommand): Promise<boolean>;
  hydrateProject(
    projectId: string,
    nodes: Node[],
    edges: Edge[],
  ): Promise<boolean>;
  flushCommands(): Promise<void>;
  dropPendingForCreatedNodes(nodeIds: readonly string[]): string[];
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  canUndo(): boolean;
  canRedo(): boolean;
  getHistory(): CommandHistoryEntry[];
  getStatus(): FlowCanvasCommandControllerStatus;
}

function clonePosition(position: { x: number; y: number }): {
  x: number;
  y: number;
} {
  return { x: position.x, y: position.y };
}

function asDataRecord(data: Node["data"] | undefined): Record<string, unknown> {
  return { ...((data ?? {}) as Record<string, unknown>) };
}

/**
 * 「该字段原本不存在」目前用 undefined 表达，但 JSON.stringify 会整条丢掉 undefined 键，
 * 服务端 RPC 又是用 `||` 合并 metadata，所以这类逆命令在服务端清不掉字段（本地能清，刷新后复现）。
 * 真正修好需要服务端支持 removeKeys 之类的删除键契约。
 */
function pickDataFields(
  data: Record<string, unknown>,
  patchData: Record<string, unknown>,
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const key of Object.keys(patchData)) {
    picked[key] = data[key];
  }
  return picked;
}

function toCanvasNode(node: Node): FlowCanvasNode {
  const next: FlowCanvasNode = {
    id: node.id,
    type: node.type ?? "textNode",
    position: clonePosition(node.position),
    data: snapshotNodeData(node.data) as Record<string, unknown>,
  };
  if (node.width != null) next.width = node.width;
  if (node.height != null) next.height = node.height;
  next.parentId = node.parentId ?? null;
  return next;
}

function toCanvasEdge(edge: Edge): FlowCanvasEdge {
  const next: FlowCanvasEdge = {
    id: edge.id,
    source: edge.source,
    target: edge.target,
  };
  if (edge.animated != null) next.animated = edge.animated;
  if (edge.data) next.data = { ...edge.data };
  if (edge.sourceHandle !== undefined)
    next.sourceHandle = edge.sourceHandle ?? null;
  if (edge.targetHandle !== undefined)
    next.targetHandle = edge.targetHandle ?? null;
  return next;
}

function toRegroupGroup(node: Node): FlowRegroupGroup {
  const group: FlowRegroupGroup = {
    id: node.id,
    type: "groupNode",
    position: clonePosition(node.position),
    data: snapshotNodeData(node.data) as Record<string, unknown>,
  };
  if (node.width != null) group.width = node.width;
  if (node.height != null) group.height = node.height;
  return group;
}

function captureNodePatch(node: Node, patch: FlowNodePatch): FlowNodePatch {
  const previous: FlowNodePatch = {};
  if (
    Object.prototype.hasOwnProperty.call(patch, "position") &&
    node.position
  ) {
    previous.position = clonePosition(node.position);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "data") && patch.data) {
    previous.data = pickDataFields(asDataRecord(node.data), patch.data);
  }
  // 原本没有 width/height/type 时这里是 undefined，序列化后整条键消失，服务端清不掉旧值；
  // 需要服务端提供 removeKeys 之类的删除键契约才能真正修好。
  if (Object.prototype.hasOwnProperty.call(patch, "width")) {
    previous.width = node.width;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "height")) {
    previous.height = node.height;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "type")) {
    previous.type = node.type;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "parentId")) {
    previous.parentId = node.parentId ?? null;
    previous.position = clonePosition(node.position);
  }
  return previous;
}

function captureEdgePatch(edge: Edge, patch: FlowEdgePatch): FlowEdgePatch {
  const previous: FlowEdgePatch = {};
  if (Object.prototype.hasOwnProperty.call(patch, "source"))
    previous.source = edge.source;
  if (Object.prototype.hasOwnProperty.call(patch, "target"))
    previous.target = edge.target;
  if (Object.prototype.hasOwnProperty.call(patch, "animated"))
    previous.animated = edge.animated;
  if (Object.prototype.hasOwnProperty.call(patch, "data") && patch.data) {
    previous.data = pickDataFields(asDataRecord(edge.data), patch.data);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "sourceHandle")) {
    previous.sourceHandle = edge.sourceHandle ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "targetHandle")) {
    previous.targetHandle = edge.targetHandle ?? null;
  }
  return previous;
}

function isDataOnlyNodePatch(patch: FlowNodePatch): boolean {
  if (patch.position != null) return false;
  if (patch.parentId !== undefined) return false;
  if (patch.width !== undefined) return false;
  if (patch.height !== undefined) return false;
  if (patch.type !== undefined) return false;
  return patch.data != null && Object.keys(patch.data).length > 0;
}

/** 时间线编辑。创建吸收只覆盖刚写下的 provider/config，不能吞掉这两项。 */
function isTimelineHistoryDataPatch(patch: FlowNodePatch): boolean {
  const data = patch.data;
  if (!data) return false;
  return (
    Object.prototype.hasOwnProperty.call(data, "segments") ||
    Object.prototype.hasOwnProperty.call(data, "playhead")
  );
}

function isStaleTargetPatch(
  command: PersistedCanvasCommand,
  state: FlowCanvasState,
): boolean {
  if (command.type === "patch_node") {
    return !state.nodes.some((node) => node.id === command.nodeId);
  }
  if (command.type === "patch_edge") {
    return !state.edges.some((edge) => edge.id === command.edgeId);
  }
  return false;
}

function captureRemainingChildPriors(
  state: FlowCanvasState,
  command: Extract<PersistedCanvasCommand, { type: "delete_elements" }>,
): FlowChildPatch[] | undefined {
  if (!command.childPatches?.length) return undefined;
  const deletedIds = new Set(command.nodeIds);
  const byId = new Map(state.nodes.map((node) => [node.id, node]));
  const patches: FlowChildPatch[] = [];
  for (const patch of command.childPatches) {
    if (deletedIds.has(patch.nodeId)) continue;
    const node = byId.get(patch.nodeId);
    patches.push({
      nodeId: patch.nodeId,
      parentId: node?.parentId ?? null,
      position: node
        ? clonePosition(node.position)
        : clonePosition(patch.position),
    });
  }
  return patches.length > 0 ? patches : undefined;
}

function cloneCanvasState(state: FlowCanvasState): FlowCanvasState {
  return {
    nodes: state.nodes.map((node) => ({
      ...node,
      position: clonePosition(node.position),
      data: { ...(node.data as Record<string, unknown>) },
    })),
    edges: state.edges.map((edge) => ({
      ...edge,
      data: edge.data ? { ...edge.data } : edge.data,
    })),
  };
}

/** priorNodes 只覆盖同 id 节点，避免缩放只传 1 个 prior 时把整张图换成子集。 */
function overlayPriorNodes(
  current: FlowCanvasState,
  priorNodes?: Node[],
): FlowCanvasState {
  if (!priorNodes?.length) return current;
  const overlay = new Map(priorNodes.map((node) => [node.id, node]));
  return {
    ...current,
    nodes: current.nodes.map((node) => overlay.get(node.id) ?? node),
  };
}

function handlesMatch(
  current: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (expected === undefined) return true;
  return (current ?? null) === (expected ?? null);
}

/**
 * 尽力而为：目标已被别的路径改成终态时跳过二次 apply。
 * reconnect 本地缺边时返回 false（apply 是 no-op），记账必须能吞掉 invert 抛错。
 */
function isOperationAlreadyApplied(
  command: PersistedCanvasCommand,
  state: FlowCanvasState,
): boolean {
  switch (command.type) {
    case "delete_elements":
      return (
        !command.nodeIds.some((id) =>
          state.nodes.some((node) => node.id === id),
        ) &&
        !command.edgeIds.some((id) =>
          state.edges.some((edge) => edge.id === id),
        )
      );
    case "reconnect_edge": {
      const edge = state.edges.find((item) => item.id === command.edgeId);
      if (!edge) return false;
      return (
        edge.source === command.source &&
        edge.target === command.target &&
        handlesMatch(edge.sourceHandle, command.sourceHandle) &&
        handlesMatch(edge.targetHandle, command.targetHandle)
      );
    }
    case "ungroup":
      return !state.nodes.some((node) => node.id === command.groupId);
    case "regroup":
      return state.nodes.some((node) => node.id === command.group.id);
    default:
      return false;
  }
}

function extraChildInversePatches(
  command: Extract<PersistedCanvasCommand, { type: "delete_elements" }>,
  prior: InvertCanvasCommandPriorState,
): PersistedCanvasCommand[] {
  if (!prior.previousGroupingPatches?.length) return [];
  return prior.previousGroupingPatches.map((patch, index) => {
    if (
      Object.prototype.hasOwnProperty.call(patch, "parentId") &&
      patch.position == null
    ) {
      throw new Error("patch that changes parentId must include position");
    }
    return {
      type: "patch_node" as const,
      commandId: `${command.commandId}:inv:child:${index}`,
      projectId: command.projectId,
      cause: prior.cause,
      nodeId: patch.nodeId,
      patch: {
        parentId: patch.parentId,
        position: clonePosition(patch.position),
      },
    };
  });
}

function capturePriorState(
  command: PersistedCanvasCommand,
  state: FlowCanvasState,
): InvertCanvasCommandPriorState {
  const prior: InvertCanvasCommandPriorState = { cause: "undo" };

  switch (command.type) {
    case "patch_node": {
      const node = state.nodes.find((item) => item.id === command.nodeId);
      if (node) prior.previousPatch = captureNodePatch(node, command.patch);
      break;
    }
    case "patch_edge": {
      const edge = state.edges.find((item) => item.id === command.edgeId);
      if (edge) prior.previousPatch = captureEdgePatch(edge, command.patch);
      break;
    }
    case "delete_elements": {
      const nodeIds = new Set(command.nodeIds);
      const edgeIds = new Set(command.edgeIds);
      prior.deletedNodes = state.nodes
        .filter((node) => nodeIds.has(node.id))
        .map(toCanvasNode);
      prior.deletedEdges = state.edges
        .filter((edge) => edgeIds.has(edge.id))
        .map(toCanvasEdge);
      prior.previousGroupingPatches = captureRemainingChildPriors(
        state,
        command,
      );
      break;
    }
    case "reconnect_edge": {
      const edge = state.edges.find((item) => item.id === command.edgeId);
      if (edge) {
        prior.previousConnection = {
          source: edge.source,
          target: edge.target,
          sourceHandle: edge.sourceHandle ?? null,
          targetHandle: edge.targetHandle ?? null,
        };
      }
      break;
    }
    case "ungroup": {
      const group = state.nodes.find((node) => node.id === command.groupId);
      if (group) prior.group = toRegroupGroup(group);
      break;
    }
    case "regroup": {
      const byId = new Map(state.nodes.map((node) => [node.id, node]));
      prior.previousGroupingPatches = command.childPatches.map((patch) => {
        const node = byId.get(patch.nodeId);
        return {
          nodeId: patch.nodeId,
          parentId: node?.parentId ?? null,
          position: node
            ? clonePosition(node.position)
            : clonePosition(patch.position),
        };
      });
      const removedGroups = command.removeGroupIds
        .map((groupId) => byId.get(groupId))
        .filter((node): node is Node => node != null)
        .map(toCanvasNode);
      if (removedGroups.length > 0) prior.removedGroupNodes = removedGroups;
      break;
    }
    default:
      break;
  }

  return prior;
}

function buildHistoryInverse(
  command: PersistedCanvasCommand,
  prior: InvertCanvasCommandPriorState,
): PersistedCanvasCommand[] {
  const inverse = invertCanvasCommand(command, prior);
  if (command.type === "delete_elements") {
    inverse.push(...extraChildInversePatches(command, prior));
  }
  return inverse;
}

export function createFlowCanvasCommandController(
  options: CreateFlowCanvasCommandControllerOptions,
): FlowCanvasCommandController {
  const { queue, getState, setState } = options;
  const getEnabled = options.getEnabled ?? (() => true);
  let undoStack: CommandHistoryEntry[] = [];
  let redoStack: CommandHistoryEntry[] = [];
  let historyBusy = false;

  function clearHistory(): void {
    undoStack = [];
    redoStack = [];
  }

  function recordHistory(
    command: PersistedCanvasCommand,
    prior: InvertCanvasCommandPriorState,
  ): void {
    if (command.cause === "undo" || command.cause === "redo") return;
    undoStack.push({
      command,
      inverse: buildHistoryInverse(command, prior),
    });
    redoStack = [];
  }

  /**
   * 节点刚创建后，操作区会立刻把 provider/config/继承标记写回 data。
   * 这些 patch 必须落库，但不能挡住 Ctrl+Z 对 create_node 的撤销。
   * segments / playhead 是用户编辑，必须单独留在撤销栈里。
   */
  function shouldAbsorbDataPatchIntoCreate(
    command: Extract<PersistedCanvasCommand, { type: "patch_node" }>,
  ): boolean {
    if (!isDataOnlyNodePatch(command.patch)) return false;
    if (isTimelineHistoryDataPatch(command.patch)) return false;
    for (let index = undoStack.length - 1; index >= 0; index -= 1) {
      const previous = undoStack[index]!.command;
      if (
        previous.type === "create_node" &&
        previous.node.id === command.nodeId
      ) {
        return true;
      }
      if (
        previous.type === "patch_node" &&
        previous.nodeId === command.nodeId
      ) {
        if (isDataOnlyNodePatch(previous.patch)) continue;
        return false;
      }
      if (
        previous.type === "create_edge" &&
        (previous.edge.source === command.nodeId ||
          previous.edge.target === command.nodeId)
      ) {
        continue;
      }
      return false;
    }
    return false;
  }

  /**
   * 队列 error 时禁用撤销：operation 是落库成功才记账的，
   * 失败重试前若允许 Ctrl+Z，历史顺序会插到后续 mutation 后面。
   */
  function historyAvailable(): boolean {
    if (historyBusy) return false;
    if (!getEnabled()) return false;
    const status = queue.getStatus();
    if (status.error) return false;
    if (!status.projectId || status.projectId === "new") return false;
    return true;
  }

  async function flushQueueForHistory(): Promise<boolean> {
    try {
      await queue.flush();
    } catch {
      return false;
    }
    return !queue.getStatus().error;
  }

  function dispatchCommand(
    action: CanvasAction,
    options?: DispatchCommandOptions,
  ): void {
    if (isLocalCanvasEvent(action)) {
      setState(applyCanvasCommand(getState(), action));
      return;
    }
    if (!isPersistedCanvasCommand(action)) {
      throw new Error(
        `unknown canvas action: ${(action as { type: string }).type}`,
      );
    }

    const current = getState();
    if (isStaleTargetPatch(action, current)) {
      return;
    }

    const prior = capturePriorState(
      action,
      overlayPriorNodes(current, options?.priorNodes),
    );
    setState(applyCanvasCommand(current, action));

    if (getEnabled()) {
      queue.enqueue(action);
    }

    if (options?.skipHistory) return;
    if (historyBusy) return;
    if (
      action.type === "patch_node" &&
      shouldAbsorbDataPatchIntoCreate(action)
    ) {
      return;
    }
    recordHistory(action, prior);
  }

  function dispatchCommands(
    actions: readonly CanvasAction[],
    options?: DispatchCommandOptions,
  ): void {
    const commands = actions.filter(isPersistedCanvasCommand);
    if (commands.length <= 1) {
      if (commands.length === 1) dispatchCommand(commands[0]!, options);
      return;
    }

    let state = getState();
    const applied: Array<{
      command: PersistedCanvasCommand;
      prior: InvertCanvasCommandPriorState;
    }> = [];
    for (const command of commands) {
      if (isStaleTargetPatch(command, state)) continue;
      const prior = capturePriorState(
        command,
        overlayPriorNodes(state, options?.priorNodes),
      );
      state = applyCanvasCommand(state, command);
      applied.push({ command, prior });
      if (getEnabled()) queue.enqueue(command);
    }
    if (applied.length === 0) return;
    setState(state);

    if (options?.skipHistory || historyBusy) return;
    const historied = applied.filter(
      (step) =>
        !(
          step.command.type === "patch_node" &&
          shouldAbsorbDataPatchIntoCreate(step.command)
        ),
    );
    if (historied.length === 0) return;
    if (historied.length === 1) {
      recordHistory(historied[0]!.command, historied[0]!.prior);
      return;
    }
    undoStack.push({
      command: historied[0]!.command,
      commands: historied.map((step) => step.command),
      inverse: historied
        .slice()
        .reverse()
        .flatMap((step) => buildHistoryInverse(step.command, step.prior)),
    });
    redoStack = [];
  }

  async function submitOperation(
    command: PersistedCanvasCommand,
  ): Promise<boolean> {
    if (!isPersistedCanvasCommand(command)) {
      throw new Error(
        `unknown canvas action: ${(command as { type: string }).type}`,
      );
    }
    if (!isFlowOperationCommand(command)) {
      throw new Error(`submitOperation does not accept ${command.type}`);
    }

    if (!getEnabled()) {
      const prior = capturePriorState(command, getState());
      setState(applyCanvasCommand(getState(), command));
      recordHistory(command, prior);
      return true;
    }

    try {
      queue.enqueue(command);
      await flushCommands();
    } catch {
      // 失败命令留在 pending，TopBar 重试才能重放，不能 drop 掉。
      return false;
    }

    if (queue.getStatus().error) return false;
    // flush() 若复用了上一轮 inflight，本命令可能还在 pending，不能报成功。
    return queue
      .getLastFlushed()
      .some((item) => item.commandId === command.commandId);
  }

  async function hydrateProject(
    projectId: string,
    nodes: Node[],
    edges: Edge[],
  ): Promise<boolean> {
    const status = queue.getStatus();
    try {
      if (status.projectId && status.projectId !== projectId) {
        await queue.switchProject(projectId);
      } else if (status.pendingCount > 0 || status.draining) {
        await queue.flush();
      }
    } catch {
      return false;
    }

    const after = queue.getStatus();
    if (after.pendingCount > 0 || after.draining || after.error) {
      return false;
    }

    try {
      queue.resetProject(projectId);
    } catch {
      return false;
    }

    setState(
      applyCanvasCommand(getState(), {
        type: "HYDRATE_PROJECT",
        projectId,
        nodes,
        edges,
      }),
    );
    clearHistory();
    return true;
  }

  function applyFlushedOperation(command: PersistedCanvasCommand): void {
    if (!isFlowOperationCommand(command)) return;
    try {
      const current = getState();
      if (isOperationAlreadyApplied(command, current)) return;
      const captured = capturePriorState(command, current);
      setState(applyCanvasCommand(current, command));
      if (historyBusy) return;
      recordHistory(command, captured);
    } catch {
      // 补应用/记账失败不得改变 flush 成败：命令可能已经落库。
    }
  }

  function applyLastFlushedOperations(): void {
    for (const command of queue.getLastFlushed()) {
      applyFlushedOperation(command);
    }
  }

  async function flushCommands(): Promise<void> {
    try {
      await queue.flush();
    } catch (cause) {
      applyLastFlushedOperations();
      throw cause;
    }
    applyLastFlushedOperations();
  }

  function discardHistoryForCommandIds(commandIds: readonly string[]): void {
    if (commandIds.length === 0) return;
    const ids = new Set(commandIds);
    undoStack = undoStack.filter((entry) => !ids.has(entry.command.commandId));
    redoStack = redoStack.filter((entry) => !ids.has(entry.command.commandId));
  }

  function dropPendingForCreatedNodes(nodeIds: readonly string[]): string[] {
    const dropped = queue.dropPendingForCreatedNodes(nodeIds);
    discardHistoryForCommandIds(dropped);
    return dropped;
  }

  function canUndo(): boolean {
    return undoStack.length > 0 && historyAvailable();
  }

  function canRedo(): boolean {
    return redoStack.length > 0 && historyAvailable();
  }

  async function flushPlayedCommands(
    submittedIds: string[],
    snapshot: FlowCanvasState,
  ): Promise<boolean> {
    try {
      await queue.flush();
    } catch {
      queue.dropPending(submittedIds);
      setState(snapshot);
      return false;
    }
    if (queue.getStatus().error) {
      queue.dropPending(submittedIds);
      setState(snapshot);
      return false;
    }
    return true;
  }

  async function playCommands(
    commands: PersistedCanvasCommand[],
    cause: "undo" | "redo",
  ): Promise<boolean> {
    const snapshot = cloneCanvasState(getState());
    const submittedIds: string[] = [];
    try {
      for (const raw of commands) {
        const command: PersistedCanvasCommand = { ...raw, cause };
        submittedIds.push(command.commandId);
        if (isFlowOperationCommand(command)) {
          // 操作命令不能和 mutation 混在同一次请求里，先把前面的位置/数据改动落完。
          if (!(await flushPlayedCommands(submittedIds, snapshot)))
            return false;
          const ok = await submitOperation(command);
          if (!ok) {
            queue.dropPending(submittedIds);
            setState(snapshot);
            return false;
          }
          continue;
        }
        dispatchCommand(command);
      }
      // 同一层撤销里的多条 mutation 先全部改本地，再一次提交，避免节点一个一个回去。
      return flushPlayedCommands(submittedIds, snapshot);
    } catch {
      queue.dropPending(submittedIds);
      setState(snapshot);
      return false;
    }
  }

  async function undo(): Promise<boolean> {
    if (!canUndo()) return false;
    historyBusy = true;
    try {
      if (!(await flushQueueForHistory())) return false;
      if (undoStack.length === 0) return false;
      const entry = undoStack[undoStack.length - 1]!;
      const ok = await playCommands(entry.inverse, "undo");
      if (!ok) return false;
      undoStack.pop();
      redoStack.push(entry);
      return true;
    } finally {
      historyBusy = false;
    }
  }

  async function redo(): Promise<boolean> {
    if (!canRedo()) return false;
    historyBusy = true;
    try {
      if (!(await flushQueueForHistory())) return false;
      if (redoStack.length === 0) return false;
      const entry = redoStack[redoStack.length - 1]!;
      const forward =
        entry.commands && entry.commands.length > 0
          ? entry.commands
          : [entry.command];
      const ok = await playCommands(forward, "redo");
      if (!ok) return false;
      redoStack.pop();
      undoStack.push(entry);
      return true;
    } finally {
      historyBusy = false;
    }
  }

  function getHistory(): CommandHistoryEntry[] {
    return undoStack.map((entry) => ({
      command: entry.command,
      ...(entry.commands ? { commands: [...entry.commands] } : {}),
      inverse: [...entry.inverse],
    }));
  }

  function getStatus(): FlowCanvasCommandControllerStatus {
    const status = queue.getStatus();
    return {
      isSaving: status.draining,
      saveError: status.error,
    };
  }

  return {
    dispatchCommand,
    dispatchCommands,
    submitOperation,
    hydrateProject,
    flushCommands,
    dropPendingForCreatedNodes,
    undo,
    redo,
    canUndo,
    canRedo,
    getHistory,
    getStatus,
  };
}
