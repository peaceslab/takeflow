import { useCallback, useState } from "react";
import {
  assertCurrent,
  previewStages,
  runTarget,
  structureCommands,
} from "@canvas/lib/flow/agentOperations";
import { useReactFlow, type Node, type Edge } from "@xyflow/react";
import {
  checkEdit,
  describeGraph,
  nodeContent,
  type GraphEdit,
} from "@/lib/agent-graph";
import { generateNodeId } from "@canvas/lib/id";
import { createFlowNode } from "@canvas/lib/flow/nodeFactory";
import { createFlowEdge } from "@canvas/lib/flow/edgeFactory";
import { groupNodeIdsIntoNewGroup } from "@canvas/lib/flow/grouping";
import { plainTextToRichTextDoc } from "@canvas/lib/flow/textNodeRichText";
import {
  toCreateNodeCommand,
  toPatchNodeCommand,
  toCreateEdgeCommand,
} from "@canvas/lib/flow/toCanvasCommands";
import type { CanvasAgentHost } from "./useCanvasAgent";
import type { AgentNodePlacement } from "./useAgentNodePlacement";

function fields(type: string, name?: string, content?: string) {
  return {
    ...(name ? { name } : {}),
    ...(content
      ? type === "textNode"
        ? { result: content, richText: plainTextToRichTextDoc(content) }
        : { prompt: content }
      : {}),
  };
}

function layout(edit: GraphEdit, placement: AgentNodePlacement) {
  const depth = new Map(edit.create.map((n) => [n.id, 0]));
  for (let i = 0; i < edit.create.length; i++) {
    for (const { source, target } of edit.connect) {
      if (depth.has(target) && depth.has(source))
        depth.set(target, Math.max(depth.get(target)!, depth.get(source)! + 1));
    }
  }
  const rows = new Map<number, number>();
  const slots = edit.create.map((n) => {
    const col = depth.get(n.id)!;
    const row = rows.get(col) || 0;
    rows.set(col, row + 1);
    return { x: col * 620, y: row * 520 };
  });
  const anchor = placement.nextPosition({
    width: Math.max(...slots.map((s) => s.x)) + 600,
    height: Math.max(...slots.map((s) => s.y)) + 500,
  });
  return slots.map((s) => ({ x: s.x + anchor.x + 50, y: s.y + anchor.y + 60 }));
}

type Proposal = {
  messageId: string;
  edit: GraphEdit;
  nodes: Node[];
  edges: Edge[];
  stages?: string[][];
  canvasId: string;
};
export function useGraphEdit(
  host: CanvasAgentHost,
  placement: AgentNodePlacement,
) {
  const { canvasId, getNodes, getEdges, dispatchCommands, canEdit, fitView } =
    host;
  const { fitBounds } = useReactFlow();
  const [proposal, setProposal] = useState<Proposal>();
  const context = useCallback(
    (messageId: string) => {
      const nodes = getNodes();
      const edges = getEdges();
      const graph = describeGraph(nodes, edges);
      return {
        graph,
        onEdit: (edit: GraphEdit) => {
          checkEdit(graph, edit);
          const stages = edit.operation
            ? previewStages(edit.operation, nodes, edges)
            : undefined;
          setProposal({ edit, nodes, edges, stages, messageId, canvasId });
        },
      };
    },
    [canvasId, getNodes, getEdges],
  );
  function apply() {
    if (!proposal || !canEdit || proposal.canvasId !== canvasId)
      throw Error("当前画布不可编辑");
    const { edit, nodes } = proposal;
    const live = getNodes();
    const edges = getEdges();
    const graph = describeGraph(live, edges);
    // Include all live links for cycle detection, even beyond the model context limit.
    checkEdit({ ...graph, edges }, edit);
    if (host.runner.groupRuns.length || host.runner.confirm)
      throw Error("已有分组正在执行或等待确认");
    if (edit.operation) {
      const op = edit.operation;
      if (op.action === "inspect") {
        host.runner.inspect(previewStages(op, live, edges).flat());
        return;
      }
      assertCurrent(op, nodes, live, proposal.edges, edges);
      if (op.action === "run" || op.action === "retry") {
        const stages = previewStages(op, live, edges);
        if (JSON.stringify(stages) !== JSON.stringify(proposal.stages))
          throw Error("执行计划已变化，请重新确认");
        host.runner.startAgentRun(runTarget(op));
        return;
      }
      const commands = structureCommands(canvasId, live, edges, op);
      if (commands.length) dispatchCommands(commands);
      if (op.action === "layout" || op.action === "regroup")
        requestAnimationFrame(() =>
          fitView({ padding: 0.14, duration: 350, maxZoom: 1 }),
        );
      return;
    }
    const patches = edit.update.map((n) => {
      const old = nodes.find((v) => v.id === n.id);
      const current = live.find((v) => v.id === n.id);
      if (
        !old ||
        !current ||
        old.type !== current.type ||
        old.data.name !== current.data.name ||
        nodeContent(old) !== nodeContent(current) ||
        ["pending", "queued", "processing"].includes(
          String(current.data.status),
        )
      )
        throw Error("目标节点已更改或正在运行，请重新发起修改");
      return toPatchNodeCommand(canvasId, n.id, {
        data: fields(current.type!, n.name, n.content),
      });
    });
    const slots = edit.create.length ? layout(edit, placement) : [];
    const fresh = edit.create.map((n, i) =>
      createFlowNode(n.type, slots[i], {
        data:
          n.type === "textNode" && n.asPrompt
            ? { name: n.name, prompt: n.content }
            : fields(n.type, n.name, n.content),
      }),
    );
    const ids = new Map(edit.create.map((n, i) => [n.id, fresh[i].id]));
    const grouped =
      fresh.length > 1
        ? groupNodeIdsIntoNewGroup(
            fresh,
            new Set(ids.values()),
            generateNodeId(),
            { name: "智能体工作流" },
          )
        : fresh;
    const commands = [
      ...grouped.map((n) => toCreateNodeCommand(canvasId, n, "user")),
      ...patches,
      ...edit.connect.map((e) =>
        toCreateEdgeCommand(
          canvasId,
          createFlowEdge(
            ids.get(e.source) ?? e.source,
            ids.get(e.target) ?? e.target,
          ),
          "user",
        ),
      ),
    ];
    dispatchCommands(commands);
    // Virtualized children may not have measurements yet. The group's
    // geometry is already known, including offscreen members.
    const root = grouped[0];
    if (root)
      requestAnimationFrame(
        () =>
          void fitBounds(
            {
              ...root.position,
              width: root.width ?? 480,
              height: root.height ?? 320,
            },
            { padding: 0.2, duration: 350 },
          ),
      );
  }
  return {
    proposal: proposal?.canvasId === canvasId ? proposal : undefined,
    context,
    apply,
    dismiss: () => setProposal(undefined),
  };
}
