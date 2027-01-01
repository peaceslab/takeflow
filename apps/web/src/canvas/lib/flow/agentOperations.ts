import type { Node, Edge } from "@xyflow/react";
import {
  describeGraph,
  replacementLinks,
  type GraphOperation,
} from "@/lib/agent-graph";
import { generateNodeId } from "@canvas/lib/id";
import {
  applyCanvasLayout,
  applyGroupLayout,
  detachBundleNodesToRoot,
} from "./grouping";
import {
  buildDeleteElementsFromRemoved,
  buildGroupCommand,
  buildUngroupCommand,
} from "./flowStructuralCommands";
import {
  dispatchPatchesForNodeChanges,
  toCreateEdgeCommand,
} from "./toCanvasCommands";
import { createFlowEdge } from "./edgeFactory";
import type { CanvasAction } from "./flowCanvasCommands";
import { collectGroupDescendantIds } from "./groupRun";
import { planAgentRun, type RunTarget } from "./agentRun";

export const labels = {
  layout: "整理布局",
  regroup: "重新分组",
  ungroup: "解散分组并保留成员",
  delete: "删除节点与关联连线",
  disconnect: "断开连线",
  replace: "替换节点并转移连线",
  run: "执行工作流",
  retry: "定向重试",
  inspect: "检查生成结果",
};

export function scopeIds(op: GraphOperation, nodes: Node[]) {
  if (["layout", "inspect", "run", "ungroup"].includes(op.action)) {
    return op.ids.length
      ? [op.ids[0], ...collectGroupDescendantIds(nodes, op.ids[0])]
      : nodes.map((n) => n.id);
  }
  return op.ids;
}

export function runTarget(op: GraphOperation): RunTarget {
  return op.action === "retry"
    ? { groupId: "agent-retry", only: op.ids }
    : { groupId: op.ids[0] };
}

export function previewStages(
  op: GraphOperation,
  nodes: Node[],
  edges: Edge[],
) {
  if (op.action === "run" || op.action === "retry")
    return planAgentRun(nodes, edges, runTarget(op)).stages;
  const ids = scopeIds(op, nodes);
  if (op.action === "inspect") {
    const outputs = nodes.filter(
      (n) =>
        ids.includes(n.id) &&
        [
          "textNode",
          "imageNode",
          "videoNode",
          "audioNode",
          "panoramaNode",
        ].includes(n.type ?? ""),
    );
    if (!outputs.length) throw Error("没有可检查的生成节点");
    return [outputs.map((n) => n.id)];
  }
  return [ids];
}

// Never apply an old proposal to a different group, input, or dependency graph.
export function assertCurrent(
  op: GraphOperation,
  before: Node[],
  after: Node[],
  previous: Edge[],
  edges: Edge[],
) {
  const ids = new Set([...scopeIds(op, before), ...scopeIds(op, after)]);
  const signature = (links: Edge[]) =>
    links
      .filter((e) => ids.has(e.target) || ids.has(e.source))
      .map((e) => JSON.stringify([e.id, e.source, e.target]))
      .sort()
      .join(";");
  const stale = "节点或连线已变化，请重新生成方案";
  if (signature(previous) !== signature(edges)) throw Error(stale);
  for (const edge of edges) if (ids.has(edge.target)) ids.add(edge.source);
  const old = new Map(before.map((n) => [n.id, n]));
  const live = new Map(after.map((n) => [n.id, n]));
  for (const id of ids) {
    const n = live.get(id),
      o = old.get(id);
    if (!o || !n || n.type !== o.type || n.parentId !== o.parentId)
      throw Error(stale);
    for (const key of [
      "name",
      "prompt",
      "result",
      "provider",
      "task_id",
      "status",
    ])
      if (n.data[key] !== o.data[key]) throw Error(stale);
    if (["pending", "queued", "processing"].includes(String(n.data.status)))
      throw Error("节点正在生成，请稍后再试");
  }
}

export function structureCommands(
  canvasId: string,
  nodes: Node[],
  edges: Edge[],
  op: GraphOperation,
): CanvasAction[] {
  const { ids, action } = op;
  const [first, second] = ids;
  const commands: CanvasAction[] = [];
  const selected = new Set(ids);
  if (action === "layout") {
    const next = first
      ? applyGroupLayout(nodes, edges, first, op.layout ?? "horizontal")
      : applyCanvasLayout(nodes, edges);
    dispatchPatchesForNodeChanges(
      (batch) => commands.push(...batch),
      canvasId,
      nodes,
      next,
    );
  } else if (action === "regroup") {
    const roots = detachBundleNodesToRoot(nodes, selected).map((n) => ({
      ...n,
      selected: selected.has(n.id),
    }));
    const cmd = buildGroupCommand(canvasId, roots, generateNodeId(), op.name);
    if (!cmd) throw Error("无法创建分组");
    const parents = new Set(
      nodes
        .filter((n) => selected.has(n.id) && n.parentId)
        .map((n) => n.parentId!),
    );
    cmd.removeGroupIds = [...parents].filter(
      (id) => !nodes.some((n) => n.parentId === id && !selected.has(n.id)),
    );
    commands.push(cmd);
  } else if (action === "ungroup") {
    const cmd = buildUngroupCommand(canvasId, nodes, first);
    if (!cmd) throw Error("找不到分组");
    commands.push(cmd);
  } else if (action === "disconnect") {
    commands.push(
      buildDeleteElementsFromRemoved(
        canvasId,
        [],
        edges.filter((e) => e.source === first && e.target === second),
        nodes,
        edges,
      ),
    );
  } else if (action === "delete" || action === "replace") {
    const removed = nodes.filter((n) =>
      action === "replace" ? n.id === first : selected.has(n.id),
    );
    commands.push(
      buildDeleteElementsFromRemoved(canvasId, removed, [], nodes, edges),
    );
    if (action === "replace") {
      const graph = describeGraph(nodes, edges);
      for (const e of replacementLinks({ ...graph, edges }, first, second)) {
        commands.push(
          toCreateEdgeCommand(
            canvasId,
            createFlowEdge(e.source, e.target),
            "user",
          ),
        );
      }
    }
  }
  return commands;
}
