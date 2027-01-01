"use client";

import {
  checkAgentOutput,
  type OutputCheck,
} from "@canvas/lib/flow/checkAgentOutput";
import { createUuid } from "@canvas/lib/id";
import { planAgentRun, type RunTarget } from "@canvas/lib/flow/agentRun";
import {
  bindCanvasTools,
  type CanvasToolsT,
} from "@canvas/lib/flow/canvasToolsI18n";

import {
  useLayoutEffect,
  useMemo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
import type { Edge, Node } from "@xyflow/react";
import { toast } from "sonner";
import {
  buildGroupRunPlan,
  collectGroupDescendantIds,
  collectGroupRunWatchIds,
  evaluateGroupRun,
  freezeGroupRunIncomingEdges,
  groupRunCancelDecision,
  groupRunMemberOverlap,
  groupRunNodeWatchToken,
  groupRunSkippedByDraftFinal,
  summarizeGroupRun,
  type GroupRunEdge,
  type GroupRunNode,
  type GroupRunTerminalStatus,
} from "@canvas/lib/flow/groupRun";
import {
  outcomeFromGenerateError,
  prepareGroupRunDraft,
  waitForGroupRunDraftCommit,
  type GroupRunSubmitOutcome,
} from "@canvas/lib/flow/groupRunLiveDraft";

function localizedGroupRunCountLine(count: number, t: CanvasToolsT): string {
  return t("groupRun.count", { count });
}

export type AgentRunReport = {
  id: string;
  checks: Record<string, OutputCheck>;
  checking: string[];
  groupId: string;
  stages: string[][];
  terminal: Record<string, GroupRunTerminalStatus>;
  cancelled: boolean;
  settled: boolean;
  running: string[];
  projectId: string;
};
export type GroupRunView = {
  groupId: string;
  completed: number;
  total: number;
  blockedNodeIds: string[];
  /** 已提交或开始时就在生成，且这次还没结束 */
  runningNodeIds: string[];
  /** 还在等上游，尚未提交 */
  standbyNodeIds: string[];
};

type ConfirmState = {
  groupId: string;
  countLine: string;
  submitIds: string[];
  waitingIds: string[];
  edges: GroupRunEdge[];
};

type ActiveGroupRun = {
  id: string;
  checks: Record<string, OutputCheck>;
  checking: string[];
  stages?: string[][];
  probe: AbortController;
  groupId: string;
  submitIds: string[];
  waitingIds: string[];
  edges: GroupRunEdge[];
  terminal: Record<string, GroupRunTerminalStatus>;
  submittedIds: string[];
  /** 已经调用 submit、还没拿到返回 */
  submittingIds: string[];
  submitBaseline: Record<string, string>;
  cancelled: boolean;
  creditStopped: boolean;
  creditToastShown: boolean;
  cancelToastShown: boolean;
  settled: boolean;
};

function toRunNode(node: Node): GroupRunNode {
  return {
    id: node.id,
    type: node.type,
    parentId: node.parentId,
    data: {
      status: node.data?.status,
      result: node.data?.result,
      seedanceDraftFinal: node.data?.seedanceDraftFinal,
    },
  };
}

function nodeFingerprint(node: Node | undefined): string {
  const data = node?.data ?? {};
  const status = typeof data.status === "string" ? data.status : "";
  const result = data.result == null ? "" : JSON.stringify(data.result);
  const taskId = data.task_id == null ? "" : String(data.task_id);
  return `${status}\0${result}\0${taskId}`;
}

export function useGroupRunController({
  nodes,
  edges,
  isReadOnly,
  projectId,
}: {
  projectId: string;
  nodes: Node[];
  edges: Edge[];
  isReadOnly: boolean;
}) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(
    () => bindCanvasTools(canvasMessages),
    [canvasMessages],
  );

  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  useLayoutEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useLayoutEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const t = useTranslations("groupRun");
  const runsRef = useRef<Map<string, ActiveGroupRun>>(new Map());
  const confirmRef = useRef<ConfirmState | null>(null);
  const pumpingRef = useRef(false);
  const [watchIds, setWatchIds] = useState<string[]>([]);
  const [groupRuns, setGroupRuns] = useState<GroupRunView[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useLayoutEffect(() => {
    confirmRef.current = confirm;
  }, [confirm]);

  const toView = (active: ActiveGroupRun): GroupRunView => {
    const completed = active.submitIds.filter(
      (id) => active.terminal[id],
    ).length;
    const unfinished = (ids: string[]) =>
      ids.filter((id) => !active.terminal[id]);
    const submitted = new Set(active.submittedIds);
    const submitting = new Set(active.submittingIds);
    return {
      groupId: active.groupId,
      completed,
      total: active.submitIds.length,
      blockedNodeIds: unfinished([...active.submitIds, ...active.waitingIds]),
      runningNodeIds: unfinished([
        ...active.submittedIds,
        ...active.submittingIds,
        ...active.waitingIds,
      ]),
      standbyNodeIds: unfinished(
        active.submitIds.filter(
          (id) => !submitted.has(id) && !submitting.has(id),
        ),
      ),
    };
  };

  const [report, setReport] = useState<AgentRunReport>();
  const reportRun = useCallback(
    (run: ActiveGroupRun) => {
      if (!run.stages) return;
      setReport({
        checks: { ...run.checks },
        checking: run.checking,
        id: run.id,
        projectId,
        groupId: run.groupId,
        stages: run.stages,
        terminal: { ...run.terminal },
        settled: run.settled,
        cancelled: run.cancelled || run.creditStopped,
        running: toView(run).runningNodeIds,
      });
    },
    [projectId],
  );
  const publish = useCallback(() => {
    const active = [...runsRef.current.values()].filter((run) => !run.settled);
    active.forEach(reportRun);
    setGroupRuns(active.map(toView));
    setWatchIds(collectGroupRunWatchIds(active));
  }, [reportRun]);

  const finish = useCallback(
    (active: ActiveGroupRun) => {
      if (active.settled) return;
      active.settled = true;
      reportRun(active);
      runsRef.current.delete(active.groupId);
      publish();
      if (active.cancelled || active.creditStopped) return;
      const { success, failed, skipped } = summarizeGroupRun(
        active.submitIds,
        active.terminal,
      );
      if (failed === 0 && skipped === 0) {
        toast.success(t("done"));
        return;
      }
      const draftFinalBlocked = groupRunSkippedByDraftFinal({
        submitIds: active.submitIds,
        edges: active.edges,
        nodes: nodesRef.current.map(toRunNode),
        terminal: active.terminal,
      });
      toast(t("summary", { success, failed, skipped }), {
        description: draftFinalBlocked ? t("draftFinalManual") : undefined,
      });
    },
    [publish, reportRun, t],
  );

  const advance = useCallback(
    async (active: ActiveGroupRun) => {
      if (active.settled) return false;
      const liveNodes = nodesRef.current.map(toRunNode);
      const evaluation = evaluateGroupRun({
        planSubmitIds: active.submitIds,
        planWaitingIds: active.waitingIds,
        edges: active.edges,
        nodes: liveNodes,
        terminal: active.terminal,
        submittedIds: active.submittedIds,
        holdSuccessIds: active.submittedIds.filter((id) => {
          const current = nodesRef.current.find((node) => node.id === id);
          const baseline = active.submitBaseline[id];
          return baseline != null && nodeFingerprint(current) === baseline;
        }),
        cancelled: active.cancelled,
        creditStopped: active.creditStopped,
      });
      // Validate a newly completed output before downstream tasks can consume it.
      // Re-evaluate after awaiting probes: the user may have cancelled in between.
      if (active.stages) {
        const toCheck = active.submittedIds
          .filter((id) => {
            if (active.terminal[id]) return false;
            const node = nodesRef.current.find((n) => n.id === id);
            return (
              evaluation.terminal[id] === "succeeded" ||
              (node?.data.status === "completed" &&
                nodeFingerprint(node) !== active.submitBaseline[id])
            );
          })
          .slice(0, 3);
        if (toCheck.length) {
          active.checking = toCheck;
          publish();
          await Promise.all(
            toCheck.map(async (id) => {
              const node = nodesRef.current.find((n) => n.id === id);
              if (!node) return;
              const fingerprint = nodeFingerprint(node);
              const check = await checkAgentOutput(
                node,
                active.probe.signal,
              ).catch(() => ({ ok: false, message: "无法读取结果" }));
              if (
                active.settled ||
                nodeFingerprint(nodesRef.current.find((n) => n.id === id)) !==
                  fingerprint
              )
                return;
              active.checks[id] = check;
              active.terminal[id] = check.ok ? "succeeded" : "failed";
            }),
          );
          active.checking = [];
          return !active.settled;
        }
      }
      active.terminal = evaluation.terminal;
      publish();
      if (evaluation.finished) {
        finish(active);
        return false;
      }

      const ready = evaluation.readyToSubmit.filter(
        (id) =>
          !active.submittedIds.includes(id) &&
          !active.submittingIds.includes(id) &&
          !active.terminal[id],
      );
      if (ready.length === 0) return false;

      const outcomes = await Promise.all(
        ready.map(async (id) => {
          if (active.settled || active.cancelled) return null;
          const current = nodesRef.current.find((node) => node.id === id);
          active.submitBaseline[id] = nodeFingerprint(current);
          const draft = await prepareGroupRunDraft(id, {
            hasIncomingEdge: active.edges.some((edge) => edge.target === id),
            wait: () => waitForGroupRunDraftCommit(id),
          });
          if (active.settled || active.cancelled) return null;
          let outcome: GroupRunSubmitOutcome;
          if (!draft || draft.toolBusy || !draft.canSubmit) {
            outcome = { status: "skipped" };
          } else {
            active.submittingIds.push(id);
            if (active.stages) publish();
            try {
              outcome = await draft.submit();
            } catch (error) {
              outcome = outcomeFromGenerateError(error);
            }
          }
          if (active.settled) return null;
          return { id, outcome };
        }),
      );

      if (active.settled) return false;

      for (const item of outcomes) {
        if (!item) continue;
        const { id, outcome } = item;
        active.submittingIds = active.submittingIds.filter(
          (itemId) => itemId !== id,
        );
        if (outcome.status === "submitted") active.submittedIds.push(id);
        else if (outcome.status === "insufficient-credits") {
          active.terminal[id] = "failed";
          active.creditStopped = true;
          if (!active.creditToastShown) {
            active.creditToastShown = true;
            toast.error(tTools("toast.creditsStopped"));
          }
        } else if (outcome.status === "failed") active.terminal[id] = "failed";
        else active.terminal[id] = "skipped";
      }
      if (active.cancelled) {
        const decision = groupRunCancelDecision({
          submitIds: active.submitIds,
          waitingIds: active.waitingIds,
          submittedIds: active.submittedIds,
          submittingIds: active.submittingIds,
          terminal: active.terminal,
        });
        active.terminal = decision.terminal;
        if (decision.settle) finish(active);
        else publish();
        return false;
      }
      publish();
      return outcomes.some((item) => item != null) || active.creditStopped;
    },
    [finish, publish, tTools],
  );

  const pump = useCallback(async () => {
    if (pumpingRef.current) return;
    pumpingRef.current = true;
    try {
      let guard = 0;
      // Each round submits, verifies, or settles at least one node.
      const limit = [...runsRef.current.values()].reduce(
        (sum, run) => sum + run.submitIds.length * 2 + 1,
        1,
      );
      while (guard < limit) {
        guard += 1;
        const actives = [...runsRef.current.values()].filter(
          (run) => !run.settled,
        );
        if (actives.length === 0) return;
        const progressed = await Promise.all(
          actives.map((active) => advance(active)),
        );
        if (!progressed.some(Boolean)) return;
      }
    } finally {
      pumpingRef.current = false;
    }
  }, [advance]);

  const cancelActive = useCallback(
    (active: ActiveGroupRun) => {
      if (active.settled) return;
      active.cancelled = true;
      if (!active.cancelToastShown) {
        active.cancelToastShown = true;
        toast(tTools("toast.groupCancelled"));
      }
      const decision = groupRunCancelDecision({
        submitIds: active.submitIds,
        waitingIds: active.waitingIds,
        submittedIds: active.submittedIds,
        submittingIds: active.submittingIds,
        terminal: active.terminal,
      });
      active.terminal = decision.terminal;
      // 没有在途任务时马上收起进度。请求已经发出的节点继续锁住生成按钮，直到任务回写。
      if (decision.settle) finish(active);
      else publish();
    },
    [finish, publish, tTools],
  );

  const requestGroupRun = useCallback(
    (groupId: string) => {
      if (isReadOnly) return;
      const same = runsRef.current.get(groupId);
      if (same && !same.settled) {
        cancelActive(same);
        return;
      }
      const runNodes = nodesRef.current.map(toRunNode);
      const owned: string[] = [];
      for (const run of runsRef.current.values()) {
        if (run.settled) continue;
        owned.push(...run.submitIds, ...run.waitingIds);
      }
      if (
        groupRunMemberOverlap(
          owned,
          collectGroupDescendantIds(runNodes, groupId),
        )
      ) {
        toast(tTools("toast.groupRunning"));
        return;
      }
      const runEdges = edgesRef.current.map((edge) => ({
        source: edge.source,
        target: edge.target,
      }));
      const built = buildGroupRunPlan(runNodes, runEdges, groupId);
      if (!built.ok) {
        toast(
          built.reason === "cycle"
            ? tTools("toast.groupCycle")
            : tTools("toast.groupEmpty"),
        );
        return;
      }
      if (built.plan.submitIds.length === 0) {
        toast(tTools("toast.groupRunning"));
        return;
      }
      setConfirm({
        groupId,
        countLine: localizedGroupRunCountLine(
          built.plan.submitIds.length,
          tTools,
        ),
        submitIds: built.plan.submitIds,
        waitingIds: built.plan.waitingIds,
        edges: freezeGroupRunIncomingEdges(runNodes, runEdges, built.plan),
      });
    },
    [cancelActive, isReadOnly, tTools],
  );

  const cancelGroupRun = useCallback(
    (groupId: string) => {
      const active = runsRef.current.get(groupId);
      if (!active || active.settled) return;
      cancelActive(active);
    },
    [cancelActive],
  );

  const begin = useCallback(
    (
      pending: Pick<
        ConfirmState,
        "groupId" | "submitIds" | "waitingIds" | "edges"
      > & { stages?: string[][] },
    ) => {
      if (isReadOnly || runsRef.current.has(pending.groupId)) return;
      const active: ActiveGroupRun = {
        probe: new AbortController(),
        checks: {},
        checking: [],
        id: createUuid(),
        stages: pending.stages,
        groupId: pending.groupId,
        submitIds: pending.submitIds,
        waitingIds: pending.waitingIds,
        edges: pending.edges,
        terminal: {},
        submittedIds: [],
        submittingIds: [],
        submitBaseline: {},
        cancelled: false,
        creditStopped: false,
        creditToastShown: false,
        cancelToastShown: false,
        settled: false,
      };
      runsRef.current.set(pending.groupId, active);
      setConfirm(null);
      publish();
    },
    [publish, isReadOnly],
  );

  const startGroupRun = useCallback(() => {
    if (confirmRef.current) begin(confirmRef.current);
  }, [begin]);

  const startAgentRun = useCallback(
    (target: RunTarget) => {
      if (isReadOnly) throw Error("当前画布为只读");
      if (confirmRef.current || runsRef.current.size)
        throw Error("已有分组正在执行或等待确认");
      begin(planAgentRun(nodesRef.current, edgesRef.current, target));
    },
    [begin, isReadOnly],
  );

  const cancelConfirm = useCallback(() => setConfirm(null), []);

  const watchKey = watchIds
    .map((id) => {
      const node = nodes.find((item) => item.id === id);
      return groupRunNodeWatchToken(id, node?.data);
    })
    .sort()
    .join("|");

  useEffect(() => {
    if (runsRef.current.size === 0) return;
    void pump();
  }, [pump, watchKey]);

  useEffect(() => {
    const runs = runsRef.current;
    return () => {
      for (const active of runs.values()) {
        active.cancelled = true;
        active.settled = true;
        active.probe.abort();
      }
      runs.clear();
    };
  }, [projectId]);

  return {
    startAgentRun,
    inspect: (ids: string[]) =>
      setReport({
        checks: {},
        checking: [],
        id: createUuid(),
        groupId: "agent-inspect",
        stages: [ids],
        terminal: {},
        settled: true,
        cancelled: false,
        running: [],
        projectId,
      }),
    report: report?.projectId === projectId ? report : undefined,
    groupRuns,
    confirm,
    requestGroupRun,
    cancelGroupRun,
    startGroupRun,
    cancelConfirm,
    suspendVirtualization: groupRuns.length > 0,
  };
}
