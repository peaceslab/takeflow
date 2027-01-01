import type { Node, Edge } from "@xyflow/react";
import {
  buildGroupRunPlan,
  collectGroupDescendantIds,
  freezeGroupRunIncomingEdges,
} from "./groupRun";

export type RunTarget = { groupId: string; only?: string[] };

export function planAgentRun(nodes: Node[], edges: Edge[], target: RunTarget) {
  const group = nodes.find(
    (n) => n.id === target.groupId && n.type === "groupNode",
  );
  if (!target.only && !group) throw Error("工作流分组已不存在");
  const ids = target.only ?? collectGroupDescendantIds(nodes, target.groupId);
  const selected = new Set(ids);
  // A filled script with no generation prompt is an input, not a model call.
  const scoped = nodes.map((n) => ({
    ...n,
    parentId:
      selected.has(n.id) &&
      !(
        n.type === "textNode" &&
        n.data.result &&
        !String(n.data.prompt ?? "").trim()
      )
        ? target.groupId
        : undefined,
  }));
  const built = buildGroupRunPlan(scoped, edges, target.groupId);
  if (!built.ok)
    throw Error(
      built.reason === "cycle" ? "工作流存在循环依赖" : "没有可执行节点",
    );
  const { plan } = built;
  if (plan.waitingIds.length) throw Error("目标中有正在执行的节点，请等待结束");
  if (target.only && plan.submitIds.length !== ids.length)
    throw Error("重试目标不可执行，请重新选择");
  const incoming = freezeGroupRunIncomingEdges(scoped, edges, plan);
  const pending = new Set(plan.submitIds);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const { source } of incoming) {
    if (pending.has(source)) continue;
    const input = byId.get(source);
    if (
      !input?.data.result ||
      ["failed", "queued", "pending", "processing"].includes(
        String(input.data.status),
      )
    ) {
      throw Error(
        "上游输入尚不可用，请先处理「" +
          String(input?.data.name || source) +
          "」",
      );
    }
  }
  const stages: string[][] = [];
  while (pending.size) {
    const ready = [...pending].filter(
      (id) => !incoming.some((e) => e.target === id && pending.has(e.source)),
    );
    if (!ready.length) throw Error("工作流存在循环依赖");
    stages.push(ready);
    ready.forEach((id) => pending.delete(id));
  }
  return { ...plan, edges: incoming, stages };
}
