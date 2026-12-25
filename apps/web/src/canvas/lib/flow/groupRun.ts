import { readSeedanceDraftFinalData } from "@canvas/lib/flow/seedanceDraft";

export type GroupRunNode = {
  id: string;
  type?: string;
  parentId?: string;
  data?: { status?: unknown; result?: unknown; seedanceDraftFinal?: unknown };
};

export type GroupRunEdge = { source: string; target: string };

export type GroupRunTerminalStatus = "succeeded" | "failed" | "skipped" | "cancelled";

export type GroupRunPlan = {
  groupId: string;
  memberIds: string[];
  submitIds: string[];
  waitingIds: string[];
  edges: GroupRunEdge[];
};

export type GroupRunEvaluation = {
  readyToSubmit: string[];
  waiting: string[];
  terminal: Record<string, GroupRunTerminalStatus>;
  finished: boolean;
};

const EXECUTABLE = new Set([
  "textNode",
  "imageNode",
  "videoNode",
  "audioNode",
  "panoramaNode",
]);
const INPUT = new Set([
  "uploadNode",
  "processedImageNode",
  "processedVideoNode",
  "processedAudioNode",
]);
const IGNORED = new Set(["directorNode", "reversePromptNode", "groupNode"]);
const BUSY = new Set(["pending", "processing", "queued"]);

function statusOf(node: GroupRunNode | undefined): string {
  const status = node?.data?.status;
  return typeof status === "string" && status ? status : "idle";
}

/** 正片需用户看过样片后手动确认，整组执行不提交它，只把已有结果当作下游输入 */
function isDraftFinalNode(node: GroupRunNode | undefined): boolean {
  return node?.type === "videoNode" && readSeedanceDraftFinalData(node.data) != null;
}

function isInputNode(node: GroupRunNode | undefined): boolean {
  return INPUT.has(node?.type ?? "") || isDraftFinalNode(node);
}

function isExecutableNode(node: GroupRunNode | undefined): boolean {
  return EXECUTABLE.has(node?.type ?? "") && !isDraftFinalNode(node);
}

function hasUsableResult(node: GroupRunNode | undefined): boolean {
  if (!node?.data) return false;
  const result = node.data.result;
  if (result == null || result === "") return false;
  return !BUSY.has(statusOf(node));
}

export function collectGroupDescendantIds(nodes: GroupRunNode[], groupId: string): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes
    .filter((node) => {
      const seen = new Set<string>();
      let current = node.parentId;
      while (current) {
        if (current === groupId) return true;
        if (seen.has(current)) return false;
        seen.add(current);
        current = byId.get(current)?.parentId;
      }
      return false;
    })
    .map((node) => node.id);
}

function hasExecutableCycle(ids: string[], edges: GroupRunEdge[]): boolean {
  const set = new Set(ids);
  const next = new Map<string, string[]>();
  for (const edge of edges) {
    if (!set.has(edge.source) || !set.has(edge.target)) continue;
    if (edge.source === edge.target) return true;
    const list = next.get(edge.source) ?? [];
    list.push(edge.target);
    next.set(edge.source, list);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (id: string): boolean => {
    const mark = color.get(id) ?? 0;
    if (mark === 1) return true;
    if (mark === 2) return false;
    color.set(id, 1);
    for (const target of next.get(id) ?? []) {
      if (visit(target)) return true;
    }
    color.set(id, 2);
    return false;
  };
  return ids.some((id) => visit(id));
}

export function buildGroupRunPlan(
  nodes: GroupRunNode[],
  edges: GroupRunEdge[],
  groupId: string,
): { ok: true; plan: GroupRunPlan } | { ok: false; reason: "empty" | "cycle" } {
  const memberIds = collectGroupDescendantIds(nodes, groupId);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const executable = memberIds.filter((id) => isExecutableNode(byId.get(id)));
  if (executable.length === 0) return { ok: false, reason: "empty" };
  const executableSet = new Set(executable);
  const relevant = edges.filter(
    (edge) => executableSet.has(edge.source) && executableSet.has(edge.target),
  );
  if (hasExecutableCycle(executable, relevant)) return { ok: false, reason: "cycle" };
  const waitingIds = executable.filter((id) => BUSY.has(statusOf(byId.get(id))));
  const waiting = new Set(waitingIds);
  return {
    ok: true,
    plan: {
      groupId,
      memberIds,
      submitIds: executable.filter((id) => !waiting.has(id)),
      waitingIds,
      edges: relevant,
    },
  };
}

export function freezeGroupRunIncomingEdges(
  nodes: GroupRunNode[],
  edges: GroupRunEdge[],
  plan: GroupRunPlan,
): GroupRunEdge[] {
  const submit = new Set(plan.submitIds);
  const members = new Set(plan.memberIds);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const extra = edges.filter((edge) => {
    if (!submit.has(edge.target)) return false;
    if (plan.edges.some((item) => item.source === edge.source && item.target === edge.target)) {
      return false;
    }
    const source = byId.get(edge.source);
    if (!source) return false;
    const type = source.type ?? "";
    if (IGNORED.has(type)) return false;
    if (isInputNode(source)) return true;
    if (members.has(edge.source) && EXECUTABLE.has(type)) return false;
    return EXECUTABLE.has(type);
  });
  return [...plan.edges, ...extra];
}

export function evaluateGroupRun(input: {
  planSubmitIds: string[];
  planWaitingIds: string[];
  edges: GroupRunEdge[];
  nodes: GroupRunNode[];
  terminal: Record<string, GroupRunTerminalStatus>;
  submittedIds: string[];
  /** 已提交但节点数据还是提交前的快照时，不要把旧结果当成这次成功。 */
  holdSuccessIds?: readonly string[];
  cancelled: boolean;
  creditStopped: boolean;
}): GroupRunEvaluation {
  const byId = new Map(input.nodes.map((node) => [node.id, node]));
  const terminal: Record<string, GroupRunTerminalStatus> = { ...input.terminal };
  const submitSet = new Set(input.planSubmitIds);
  const waitingSet = new Set(input.planWaitingIds);
  const submittedSet = new Set(input.submittedIds);
  const holdSuccess = new Set(input.holdSuccessIds ?? []);
  const predecessors = new Map<string, string[]>();
  for (const edge of input.edges) {
    const list = predecessors.get(edge.target) ?? [];
    list.push(edge.source);
    predecessors.set(edge.target, list);
  }

  for (const id of [...input.planWaitingIds, ...input.submittedIds]) {
    if (terminal[id]) continue;
    const node = byId.get(id);
    if (!node) {
      terminal[id] = "cancelled";
      continue;
    }
    if (statusOf(node) === "failed") terminal[id] = "failed";
    else if (!holdSuccess.has(id) && hasUsableResult(node)) terminal[id] = "succeeded";
  }

  const decide = (id: string): "skip" | "wait" | "ready" => {
    let wait = false;
    for (const sourceId of predecessors.get(id) ?? []) {
      const internal = submitSet.has(sourceId) || waitingSet.has(sourceId);
      if (internal) {
        const sourceTerminal = terminal[sourceId];
        if (sourceTerminal === "succeeded") continue;
        if (
          sourceTerminal === "failed" ||
          sourceTerminal === "skipped" ||
          sourceTerminal === "cancelled"
        ) {
          return "skip";
        }
        wait = true;
        continue;
      }
      const source = byId.get(sourceId);
      const type = source?.type ?? "";
      if (!source || IGNORED.has(type)) continue;
      if (!INPUT.has(type) && !EXECUTABLE.has(type)) continue;
      if (BUSY.has(statusOf(source))) {
        wait = true;
        continue;
      }
      if (!hasUsableResult(source)) return "skip";
    }
    return wait ? "wait" : "ready";
  };

  let guard = 0;
  let changed = true;
  while (changed && guard <= input.planSubmitIds.length + 1) {
    changed = false;
    guard += 1;
    for (const id of input.planSubmitIds) {
      if (terminal[id] || submittedSet.has(id)) continue;
      if (!byId.has(id)) {
        terminal[id] = "cancelled";
        changed = true;
        continue;
      }
      if (input.cancelled || input.creditStopped) {
        terminal[id] = "cancelled";
        changed = true;
        continue;
      }
      if (decide(id) === "skip") {
        terminal[id] = "skipped";
        changed = true;
      }
    }
  }

  const readyToSubmit: string[] = [];
  const waiting: string[] = [];
  for (const id of input.planSubmitIds) {
    if (terminal[id] || submittedSet.has(id)) continue;
    if (decide(id) === "ready") readyToSubmit.push(id);
    else waiting.push(id);
  }

  const submitDone = input.planSubmitIds.every((id) => terminal[id] != null);
  const waitingDone = input.planWaitingIds.every((id) => terminal[id] != null);
  return {
    readyToSubmit,
    waiting,
    terminal,
    finished: submitDone && waitingDone,
  };
}

export function summarizeGroupRun(
  submitIds: readonly string[],
  terminal: Record<string, GroupRunTerminalStatus>,
) {
  const count = (status: GroupRunTerminalStatus) =>
    submitIds.filter((id) => terminal[id] === status).length;
  return {
    success: count("succeeded"),
    failed: count("failed"),
    skipped: count("skipped"),
  };
}

/** 是否有节点因为上游正片还没有可用结果而被跳过 */
export function groupRunSkippedByDraftFinal(input: {
  submitIds: readonly string[];
  edges: readonly GroupRunEdge[];
  nodes: GroupRunNode[];
  terminal: Record<string, GroupRunTerminalStatus | undefined>;
}): boolean {
  const byId = new Map(input.nodes.map((node) => [node.id, node]));
  const skipped = new Set(input.submitIds.filter((id) => input.terminal[id] === "skipped"));
  return input.edges.some((edge) => {
    if (!skipped.has(edge.target)) return false;
    const source = byId.get(edge.source);
    return isDraftFinalNode(source) && !hasUsableResult(source);
  });
}

export type GroupRunWatchSource = {
  submitIds: readonly string[];
  waitingIds: readonly string[];
  edges: readonly GroupRunEdge[];
  terminal: Record<string, GroupRunTerminalStatus | undefined>;
};

/**
 * 取消时把还没发出去的提交目标记为取消。
 * 已经写入 submittedIds、或正在等待提交返回的节点保持原终端状态。
 */
export function terminalAfterGroupRunCancel(
  submitIds: readonly string[],
  submittedIds: readonly string[],
  terminal: Record<string, GroupRunTerminalStatus | undefined>,
): Record<string, GroupRunTerminalStatus> {
  const submitted = new Set(submittedIds);
  const next: Record<string, GroupRunTerminalStatus> = {};
  for (const [id, status] of Object.entries(terminal)) {
    if (status) next[id] = status;
  }
  for (const id of submitIds) {
    if (next[id] || submitted.has(id)) continue;
    next[id] = "cancelled";
  }
  return next;
}

/**
 * 没有在途提交、也没有开始时就在生成的节点时，取消可以立刻结束这次运行。
 * 请求已经发出或仍在等待返回的节点留到任务自己回写。
 */
export function groupRunCancelDecision(input: {
  submitIds: readonly string[];
  waitingIds: readonly string[];
  submittedIds: readonly string[];
  submittingIds: readonly string[];
  terminal: Record<string, GroupRunTerminalStatus | undefined>;
}): { terminal: Record<string, GroupRunTerminalStatus>; settle: boolean } {
  const terminal = terminalAfterGroupRunCancel(
    input.submitIds,
    [...input.submittedIds, ...input.submittingIds],
    input.terminal,
  );
  const submitDone = input.submitIds.every((id) => terminal[id] != null);
  const waitingDone = input.waitingIds.every((id) => terminal[id] != null);
  return { terminal, settle: submitDone && waitingDone };
}

/** 状态或结果内容变化都能改变监听键，对象结果按 JSON 比较。 */
export function groupRunNodeWatchToken(
  id: string,
  data: { status?: unknown; result?: unknown } | undefined,
): string {
  const status = typeof data?.status === "string" ? data.status : "";
  let result = "";
  if (data?.result != null) {
    try {
      result = JSON.stringify(data.result);
    } catch {
      result = String(data.result);
    }
  }
  return `${id}:${status}:${result}`;
}

/**
 * 调度要盯住的节点：还没结束的提交目标，以及它们冻结连线上的起点。
 * 组外文本、组内上传节点完成后，起点状态变化才能把下游叫醒。
 */
export function collectGroupRunWatchIds(runs: readonly GroupRunWatchSource[]): string[] {
  const ids = new Set<string>();
  for (const run of runs) {
    for (const id of [...run.submitIds, ...run.waitingIds]) {
      if (!run.terminal[id]) ids.add(id);
    }
    for (const edge of run.edges) {
      if (run.terminal[edge.target]) continue;
      ids.add(edge.source);
    }
  }
  return [...ids];
}

/** 新分组的后代里是否还有节点属于一次未结束的整组运行。 */
export function groupRunMemberOverlap(
  activeNodeIds: readonly string[],
  candidateNodeIds: readonly string[],
): boolean {
  const owned = new Set(activeNodeIds);
  return candidateNodeIds.some((id) => owned.has(id));
}
