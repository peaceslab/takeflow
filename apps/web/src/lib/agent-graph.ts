import { z } from "zod";

const ref = z.string().trim().min(1).max(100);
const title = z.string().trim().min(1).max(64);
const body = z.string().trim().min(1).max(6000);
const link = z.object({ source: ref, target: ref });
export const graphSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: ref,
        type: ref,
        name: z.string().max(100),
        selected: z.boolean(),
        content: z.string().max(600),
        parent: ref.optional(),
        status: z.string().max(40).optional(),
        hasResult: z.boolean().optional(),
      }),
    )
    .max(500),
  edges: z.array(link).max(1500),
  omitted: z.number().int().nonnegative(),
});

export const operationSchema = z.object({
  action: z.enum([
    "layout",
    "regroup",
    "ungroup",
    "delete",
    "disconnect",
    "replace",
    "run",
    "retry",
    "inspect",
  ]),
  ids: z.array(ref).max(100),
  name: title.optional(),
  layout: z.enum(["grid", "horizontal"]).optional(),
});
export type GraphOperation = z.infer<typeof operationSchema>;
export const nodeEditSchema = z.object({
  create: z
    .array(
      z.object({
        id: z.string().regex(/^new_[a-zA-Z0-9_]{1,40}$/),
        type: z.enum(["textNode", "imageNode", "videoNode", "audioNode"]),
        name: title,
        content: body,
        asPrompt: z.boolean().optional(),
      }),
    )
    .max(40),
  update: z
    .array(
      z.object({ id: ref, name: title.optional(), content: body.optional() }),
    )
    .max(40),
  connect: z.array(link).max(100),
});

export const editSchema = nodeEditSchema.extend({
  operation: operationSchema.optional(),
});
export type AgentGraph = z.infer<typeof graphSchema>;
export type GraphEdit = z.infer<typeof editSchema>;

type Item = {
  id: string;
  type?: string;
  parentId?: string;
  selected?: boolean;
  data: Record<string, unknown>;
};
const text = (value: unknown) => (typeof value === "string" ? value : "");
export const nodeContent = (node: Item) =>
  text(node.type === "textNode" ? node.data.result || node.data.prompt : node.data.prompt);

// Send bounded text previews, never raw media results or provider configuration.
export function describeGraph(
  nodes: Item[],
  edges: AgentGraph["edges"],
): AgentGraph {
  const visible = [...nodes]
    .sort((a, b) => Number(!!b.selected) - Number(!!a.selected))
    .slice(0, 500);
  const ids = new Set(visible.map((n) => n.id));
  return {
    nodes: visible.map((n) => ({
      id: n.id,
      type: n.type || "unknown",
      parent: n.parentId,
      name: text(n.data.name).slice(0, 100),
      selected: !!n.selected,
      status: text(n.data.status).slice(0, 40) || "idle",
      hasResult: !!text(n.data.result).trim(),
      content: nodeContent(n).slice(0, n.selected ? 600 : 100),
    })),
    edges: edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .slice(0, 1500)
      .map(({ source, target }) => ({ source, target })),
    omitted: nodes.length - visible.length,
  };
}

// Validate against both the request snapshot and the live canvas before dispatch.
export function checkEdit(graph: AgentGraph, edit: GraphEdit) {
  const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
  if (edit.operation) {
    if (edit.create.length || edit.update.length || edit.connect.length)
      throw Error("请分步提交结构操作和节点编辑");
    const { action, ids } = edit.operation;
    if (new Set(ids).size !== ids.length || ids.some((id) => !types.has(id)))
      throw Error("节点不存在或重复");
    const group = (id: string) => types.get(id) === "groupNode";
    if (action === "layout" || action === "inspect") {
      if (ids.length > 1 || (ids.length && !group(ids[0])))
        throw Error("请选择一个分组，或留空处理整张画布");
    } else if (action === "run" || action === "ungroup") {
      if (ids.length !== 1 || !group(ids[0]))
        throw Error("请指定一个已有工作流分组");
    } else if (action === "disconnect") {
      if (
        ids.length !== 2 ||
        !graph.edges.some((e) => e.source === ids[0] && e.target === ids[1])
      )
        throw Error("指定连线不存在");
    } else if (action === "replace") {
      if (
        ids.length !== 2 ||
        group(ids[0]) ||
        types.get(ids[0]) !== types.get(ids[1])
      )
        throw Error("请依次指定原节点和同类型的替代节点");
      replacementLinks(graph, ids[0], ids[1]);
    } else if (action === "retry") {
      if (
        !ids.length ||
        ids.some(
          (id) =>
            ![
              "textNode",
              "imageNode",
              "videoNode",
              "audioNode",
              "panoramaNode",
            ].includes(types.get(id)!),
        )
      )
        throw Error("请指定要重试的生成节点");
    } else if (ids.length < (action === "regroup" ? 2 : 1) || ids.some(group))
      throw Error("请指定普通节点，解散分组请用 ungroup");
    return;
  }
  const changed = new Set<string>();
  if (!edit.create.length && !edit.update.length && !edit.connect.length)
    throw Error("画布修改为空");
  for (const n of edit.update) {
    if (
      !["textNode", "imageNode", "videoNode", "audioNode"].includes(
        types.get(n.id) || "",
      ) ||
      changed.has(n.id) ||
      !(n.name || n.content)
    )
      throw Error("修改目标无效或重复，请重新选择节点");
    changed.add(n.id);
  }
  for (const n of edit.create) {
    if (types.has(n.id)) throw Error("新节点编号重复");
    types.set(n.id, n.type);
  }
  const next = new Map<string, Set<string>>();
  for (const { source, target } of graph.edges) {
    if (!next.has(source)) next.set(source, new Set());
    next.get(source)!.add(target);
  }
  for (const { source, target } of edit.connect) {
    if (
      !types.has(source) ||
      types.get(source) === "groupNode" ||
      !["textNode", "imageNode", "videoNode", "audioNode"].includes(
        types.get(target) || "",
      )
    )
      throw Error("连线端点不存在或不支持");
    if (next.get(source)?.has(target)) throw Error("连线已存在");
    const reachable = new Set([target]);
    for (const id of reachable) {
      if (id === source) throw Error("连线会形成循环依赖");
      for (const child of next.get(id) || []) reachable.add(child);
    }
    if (!next.has(source)) next.set(source, new Set());
    next.get(source)!.add(target);
  }
}

// Replacing a node transfers its links to an existing compatible node.
// Drop direct links between the pair and collapse duplicate connections.
export function replacementLinks(
  graph: AgentGraph,
  oldId: string,
  newId: string,
) {
  const kept = graph.edges.filter(
    (e) => e.source !== oldId && e.target !== oldId,
  );
  const seen = new Set(kept.map((e) => JSON.stringify([e.source, e.target])));
  const connect: AgentGraph["edges"] = [];
  for (const edge of graph.edges) {
    if (edge.source !== oldId && edge.target !== oldId) continue;
    const source = edge.source === oldId ? newId : edge.source;
    const target = edge.target === oldId ? newId : edge.target;
    const key = JSON.stringify([source, target]);
    if (source === target || seen.has(key)) continue;
    seen.add(key);
    connect.push({ source, target });
  }
  if (connect.length)
    checkEdit({ ...graph, edges: kept }, { create: [], update: [], connect });
  return connect;
}
