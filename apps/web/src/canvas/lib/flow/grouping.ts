"use client";

import type { Node, Edge } from "@xyflow/react";
import dagre from "@dagrejs/dagre";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { nextSequentialLabel, nodeNamesOfType } from "@canvas/lib/flow/defaultNodeName";

type GroupSelectedOptions = {
  padding?: number;
  name?: string;
};

function isGroupNode(node: Node): boolean {
  return node.type === "groupNode";
}

const GROUP_DEFAULT_LABELS = ["分组", "Group"];

function groupNodeName(requested: string | undefined, nodes: Node[]): string {
  const explicit = requested?.trim() ?? "";
  const label = GROUP_DEFAULT_LABELS.includes(explicit) || !explicit ? explicit || "分组" : "";
  if (!label) return explicit;
  return nextSequentialLabel(label, nodeNamesOfType(nodes, "groupNode"));
}

function getNodeAbsPosition(node: Node): { x: number; y: number } {
  // React Flow 会在 measured/内部状态中维护更精确的绝对坐标。
  // grouping 时需要用 childAbs - groupAbs 的相对坐标变换。
  const anyNode = node as Node & {
    internals?: { positionAbsolute?: { x: number; y: number } };
    positionAbsolute?: { x: number; y: number };
  };

  return (
    anyNode.internals?.positionAbsolute ??
    anyNode.positionAbsolute ??
    anyNode.position ?? { x: 0, y: 0 }
  );
}

/**
 * 画布坐标系下的绝对左上角（无 internals 时沿 parentId 链累加）。
 * 供工具条包围盒、重组前 detach 等场景与 controller 的语义对齐。
 */
export function getNodeFlowAbsolutePosition(node: Node, allNodes: Node[]): { x: number; y: number } {
  const idToNode = new Map(allNodes.map((n) => [n.id, n] as const));
  const visited = new Set<string>();

  const resolve = (n: Node): { x: number; y: number } => {
    if (visited.has(n.id)) return { x: n.position.x, y: n.position.y };
    visited.add(n.id);

    const anyN = n as Node & {
      internals?: { positionAbsolute?: { x: number; y: number } };
      positionAbsolute?: { x: number; y: number };
    };
    const abs = anyN.internals?.positionAbsolute ?? anyN.positionAbsolute;
    if (abs) return { x: abs.x, y: abs.y };

    if (!n.parentId) return { x: n.position.x, y: n.position.y };

    const parent = idToNode.get(n.parentId);
    if (!parent) return { x: n.position.x, y: n.position.y };

    const pAbs = resolve(parent);
    return { x: pAbs.x + n.position.x, y: pAbs.y + n.position.y };
  };

  return resolve(node);
}

function getNodeMeasuredOrFallbackSize(node: Node): { width: number; height: number } {
  const measuredWidth = node.measured?.width;
  const measuredHeight = node.measured?.height;

  const width =
    typeof measuredWidth === "number"
      ? measuredWidth
      : typeof node.width === "number"
        ? node.width
        : NODE_DEFAULT_WIDTH;

  const height =
    typeof measuredHeight === "number"
      ? measuredHeight
      : typeof node.height === "number"
        ? node.height
        : NODE_DEFAULT_HEIGHT;

  return { width, height };
}

/** 无子节点（无 parentId 指向该 id）的 groupNode 视为空壳，重组 detach 后删除，避免残留空组 */
function removeEmptyGroupNodes(nodes: Node[]): Node[] {
  const hasChild = new Set<string>();
  for (const n of nodes) {
    if (n.parentId) hasChild.add(n.parentId);
  }
  return nodes.filter((n) => n.type !== "groupNode" || hasChild.has(n.id));
}

/** 将 bundle 内仍挂在某 parent 下的节点提到根层（绝对坐标），用于重组前与未选中的旧组脱钩 */
export function detachBundleNodesToRoot(nodes: Node[], bundleIds: Set<string>): Node[] {
  return nodes.map((node) => {
    if (!bundleIds.has(node.id) || !node.parentId) return node;
    const abs = getNodeFlowAbsolutePosition(node, nodes);
    return {
      ...node,
      parentId: undefined,
      extent: undefined,
      position: abs,
    };
  });
}

/**
 * 将指定非 group 节点（须已无 parent）打成新组；与 groupSelectedNodes 几何逻辑一致。
 */
export function groupNodeIdsIntoNewGroup(
  nodes: Node[],
  memberIds: Set<string>,
  groupId: string,
  options: GroupSelectedOptions = {},
): Node[] {
  const padding = options.padding ?? 40;
  const extraTop = 14;

  const members = nodes.filter(
    (n) => memberIds.has(n.id) && !isGroupNode(n) && !n.parentId,
  );
  if (members.length < 2) return nodes;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of members) {
    const absPos = getNodeAbsPosition(node);
    const { width, height } = getNodeMeasuredOrFallbackSize(node);

    minX = Math.min(minX, absPos.x);
    minY = Math.min(minY, absPos.y);
    maxX = Math.max(maxX, absPos.x + width);
    maxY = Math.max(maxY, absPos.y + height);
  }

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return nodes;
  }

  const boundsX = minX;
  const boundsY = minY;
  const boundsWidth = maxX - minX;
  const boundsHeight = maxY - minY;

  const groupX = boundsX - padding;
  const groupY = boundsY - (padding + extraTop);
  const groupWidth = Math.max(boundsWidth + padding * 2, 240);
  const groupHeight = Math.max(boundsHeight + padding * 2 + extraTop, 160);

  const memberIdSet = new Set(members.map((m) => m.id));

  const updatedNodes = nodes.map((node) => {
    if (!memberIdSet.has(node.id)) {
      return { ...node, selected: false };
    }
    return {
      ...node,
      selected: false,
      parentId: groupId,
      extent: undefined,
      position: {
        x: getNodeAbsPosition(node).x - groupX,
        y: getNodeAbsPosition(node).y - groupY,
      },
    };
  });

  const groupNode: Node = {
    id: groupId,
    type: "groupNode",
    selected: false,
    zIndex: 0,
    position: { x: groupX, y: groupY },
    width: groupWidth,
    height: groupHeight,
    draggable: true,
    data: {
      name: groupNodeName(options.name, nodes),
    },
  };

  return [groupNode, ...updatedNodes];
}

export function groupSelectedNodes(
  nodes: Node[],
  groupId: string,
  options: GroupSelectedOptions = {},
): Node[] {
  const selectedIds = new Set(
    nodes
      .filter((node) => node.selected && !isGroupNode(node) && !node.parentId)
      .map((n) => n.id),
  );
  if (selectedIds.size < 2) return nodes;
  return groupNodeIdsIntoNewGroup(nodes, selectedIds, groupId, options);
}

/**
 * 选区命中的 group：直接选中的 groupNode，或选中普通节点的 parent（且为 groupNode）。
 */
function collectHitGroupIds(selected: Node[], allNodes: Node[]): Set<string> {
  const map = new Map(allNodes.map((n) => [n.id, n] as const));
  const hit = new Set<string>();
  for (const n of selected) {
    if (n.type === "groupNode") {
      hit.add(n.id);
    } else if (n.parentId) {
      const p = map.get(n.parentId);
      if (p && p.type === "groupNode") {
        hit.add(n.parentId);
      }
    }
  }
  return hit;
}

/**
 * 框选重组：单次事务内「解组选中的 groupNode → 将 bundle 内普通节点 detach → 打新组」。
 * bundle 含：已选普通节点 + 选中 group 的已释放子节点 + **命中组内全部直接子节点**（整组纳入）。
 * 显示门槛由调用方保证：选中的非 group 节点数 >= 2。
 */
export function regroupSelectedNodes(
  nodes: Node[],
  groupId: string,
  options: GroupSelectedOptions = {},
): Node[] {
  const selected = nodes.filter((n) => n.selected);
  const selectedGroups = selected.filter((n) => n.type === "groupNode");
  const explicitNonGroup = selected.filter((n) => n.type !== "groupNode");

  if (explicitNonGroup.length < 2) return nodes;

  const selectedGroupIdSet = new Set(selectedGroups.map((g) => g.id));
  const releasedIds = new Set<string>();
  for (const n of nodes) {
    if (n.parentId && selectedGroupIdSet.has(n.parentId)) {
      releasedIds.add(n.id);
    }
  }

  const bundleIds = new Set<string>([
    ...explicitNonGroup.map((n) => n.id),
    ...releasedIds,
  ]);

  const hitGroupIds = collectHitGroupIds(selected, nodes);
  for (const gid of hitGroupIds) {
    for (const n of nodes) {
      if (n.parentId === gid && !isGroupNode(n)) {
        bundleIds.add(n.id);
      }
    }
  }

  let next = nodes;
  const groupIdsToUngroup = selectedGroups.map((g) => g.id);
  for (const gid of groupIdsToUngroup) {
    if (next.some((n) => n.id === gid && n.type === "groupNode")) {
      next = ungroupNode(next, gid);
    }
  }

  next = detachBundleNodesToRoot(next, bundleIds);
  next = removeEmptyGroupNodes(next);

  return groupNodeIdsIntoNewGroup(next, bundleIds, groupId, options);
}

// ─── 分组内子节点布局 ───────────────────────────────────────────────────────────

/** 与 GroupNode.tsx 中最小尺寸下限一致 */
const GROUP_NODE_MIN_WIDTH = 240;
const GROUP_NODE_MIN_HEIGHT = 160;
/** 节点之间的间距 */
const LAYOUT_NODE_GAP = 120;
/** 独立子图（连通分量）之间的垂直间距 */
const LAYOUT_COMPONENT_GAP = 80;
/** 分组内边距（与打组时 padding 一致） */
const LAYOUT_PADDING = 40;
/** 标题栏额外高度（与打组时 extraTop 一致） */
const LAYOUT_EXTRA_TOP = 14;

export type GroupLayoutType = "grid" | "horizontal";

export type SelectionLayoutTarget =
  | { type: "group"; groupId: string }
  | { type: "root"; nodeIds: Set<string> };

/**
 * 多选时若同时选中分组及其子节点，仅保留分组作为有效选区（与子节点选区互斥）。
 */
export function getEffectiveSelectedNodes(selectedNodes: Node[]): Node[] {
  const selectedGroupIds = new Set(
    selectedNodes.filter((n) => n.type === "groupNode").map((n) => n.id),
  );
  return selectedNodes.filter((n) => {
    if (n.type === "groupNode") return true;
    if (n.parentId && selectedGroupIds.has(n.parentId)) return false;
    return true;
  });
}

/** 有效选区是否仅为一个分组节点（布局由 GroupNode 自带工具栏承担）。 */
export function isSingleGroupOnlySelection(effectiveSelectedNodes: Node[]): boolean {
  const selectedGroups = effectiveSelectedNodes.filter((n) => n.type === "groupNode");
  const effectiveNonGroup = effectiveSelectedNodes.filter((n) => n.type !== "groupNode");
  return (
    effectiveSelectedNodes.length === 1 &&
    selectedGroups.length === 1 &&
    effectiveNonGroup.length === 0
  );
}

/**
 * 解析多选工具栏的布局目标：单选分组、同组内多选、或根层多选。
 */
export function resolveSelectionLayoutTarget(
  selectedNodes: Node[],
  allNodes: Node[],
): SelectionLayoutTarget | null {
  const effective = getEffectiveSelectedNodes(selectedNodes);
  const groups = effective.filter((n) => n.type === "groupNode");
  const nonGroup = effective.filter((n) => n.type !== "groupNode");

  if (groups.length === 1 && nonGroup.length === 0) {
    const groupId = groups[0].id;
    const childCount = allNodes.filter(
      (n) => n.parentId === groupId && n.type !== "groupNode",
    ).length;
    return childCount >= 2 ? { type: "group", groupId } : null;
  }

  if (nonGroup.length < 2) return null;

  const parentKeys = new Set(nonGroup.map((n) => n.parentId ?? ""));
  if (parentKeys.size !== 1) return null;

  const parentKey = [...parentKeys][0]!;
  if (parentKey === "") {
    return { type: "root", nodeIds: new Set(nonGroup.map((n) => n.id)) };
  }

  return { type: "group", groupId: parentKey };
}

function computeLayoutForChildren(
  children: Node[],
  edges: Edge[],
  layout: GroupLayoutType,
): {
  positions: Map<string, { x: number; y: number }>;
  contentWidth: number;
  contentHeight: number;
} {
  const getSz = getNodeMeasuredOrFallbackSize;
  const childIdSet = new Set(children.map((n) => n.id));
  const hasInternalEdges = edges.some(
    (e) => childIdSet.has(e.source) && childIdSet.has(e.target),
  );

  const newPositions = new Map<string, { x: number; y: number }>();
  let contentWidth: number;
  let contentHeight: number;

  if (layout === "horizontal") {
    if (hasInternalEdges) {
      const components = findConnectedComponents(children, edges);
      const TOP = LAYOUT_PADDING + LAYOUT_EXTRA_TOP;

      let yStart = TOP;
      let maxRight = 0;

      for (const component of components) {
        const { posMap, contentWidth: cw, contentHeight: ch } = layoutComponent(
          component,
          edges,
          getSz,
        );

        for (const node of component) {
          const pos = posMap.get(node.id)!;
          newPositions.set(node.id, {
            x: pos.x,
            y: pos.y - TOP + yStart,
          });
        }

        maxRight = Math.max(maxRight, cw);
        yStart += ch + LAYOUT_COMPONENT_GAP;
      }

      const totalHeight = yStart - LAYOUT_COMPONENT_GAP;
      contentWidth = maxRight + LAYOUT_PADDING;
      contentHeight = totalHeight + LAYOUT_PADDING;
    } else {
      const sorted = [...children].sort(
        (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
      );
      const maxHeight = Math.max(...sorted.map((n) => getSz(n).height));
      let x = LAYOUT_PADDING;

      for (const node of sorted) {
        const { width, height } = getSz(node);
        newPositions.set(node.id, {
          x,
          y: LAYOUT_PADDING + LAYOUT_EXTRA_TOP + (maxHeight - height) / 2,
        });
        x += width + LAYOUT_NODE_GAP;
      }

      contentWidth = x - LAYOUT_NODE_GAP + LAYOUT_PADDING;
      contentHeight = maxHeight + LAYOUT_PADDING * 2 + LAYOUT_EXTRA_TOP;
    }
  } else {
    const ordered = hasInternalEdges
      ? topoSortGroupChildren(children, edges).flat()
      : [...children].sort(
          (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
        );

    const cols = Math.ceil(Math.sqrt(ordered.length));
    const rows = Math.ceil(ordered.length / cols);
    const cellWidth = Math.max(...ordered.map((n) => getSz(n).width));
    const cellHeight = Math.max(...ordered.map((n) => getSz(n).height));

    for (let i = 0; i < ordered.length; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      newPositions.set(ordered[i].id, {
        x: LAYOUT_PADDING + col * (cellWidth + LAYOUT_NODE_GAP),
        y: LAYOUT_PADDING + LAYOUT_EXTRA_TOP + row * (cellHeight + LAYOUT_NODE_GAP),
      });
    }

    contentWidth =
      cols * cellWidth + (cols - 1) * LAYOUT_NODE_GAP + LAYOUT_PADDING * 2;
    contentHeight =
      rows * cellHeight +
      (rows - 1) * LAYOUT_NODE_GAP +
      LAYOUT_PADDING * 2 +
      LAYOUT_EXTRA_TOP;
  }

  return { positions: newPositions, contentWidth, contentHeight };
}

/**
 * 多选工具栏布局：已分组走 applyGroupLayout，根层多选走绝对坐标布局。
 */
export function applySelectionLayout(
  nodes: Node[],
  edges: Edge[],
  target: SelectionLayoutTarget,
  layout: GroupLayoutType,
): Node[] {
  if (target.type === "group") {
    return applyGroupLayout(nodes, edges, target.groupId, layout);
  }

  const members = nodes.filter(
    (n) => target.nodeIds.has(n.id) && !n.parentId && n.type !== "groupNode",
  );
  if (members.length < 2) return nodes;

  let originX = Number.POSITIVE_INFINITY;
  let originY = Number.POSITIVE_INFINITY;
  for (const node of members) {
    const abs = getNodeFlowAbsolutePosition(node, nodes);
    originX = Math.min(originX, abs.x);
    originY = Math.min(originY, abs.y);
  }

  const pseudoChildren = members.map((node) => {
    const abs = getNodeFlowAbsolutePosition(node, nodes);
    return {
      ...node,
      position: { x: abs.x - originX, y: abs.y - originY },
    };
  });

  const { positions } = computeLayoutForChildren(pseudoChildren, edges, layout);

  return nodes.map((node) => {
    const rel = positions.get(node.id);
    if (!rel) return node;
    return {
      ...node,
      position: { x: originX + rel.x, y: originY + rel.y },
    };
  });
}


/**
 * 将子节点按无向连通性分成独立分量。
 * 有边（不管方向）相连的节点归为同一分量；无连线的节点各自成单独分量。
 * 返回数组按分量大小降序排列（主流程在上方），大小相同时按最左节点 x 排序。
 */
function findConnectedComponents(children: Node[], edges: Edge[]): Node[][] {
  const childIds = new Set(children.map((n) => n.id));
  const parent = new Map<string, string>(children.map((n) => [n.id, n.id]));

  function find(id: string): string {
    const p = parent.get(id)!;
    if (p !== id) parent.set(id, find(p));
    return parent.get(id)!;
  }
  function union(a: string, b: string) {
    parent.set(find(a), find(b));
  }

  for (const edge of edges) {
    if (childIds.has(edge.source) && childIds.has(edge.target)) {
      union(edge.source, edge.target);
    }
  }

  const groups = new Map<string, Node[]>();
  for (const node of children) {
    const root = find(node.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(node);
  }

  return [...groups.values()].sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    const minX = (arr: Node[]) => Math.min(...arr.map((n) => n.position.x));
    return minX(a) - minX(b);
  });
}


// ─── 拓扑排序 ─────────────────────────────────────────────────────────────────

/**
 * 对组内子节点做拓扑排序（Kahn 算法）。
 * - 只考虑两端都在组内的边
 * - 同层内按节点当前 x 坐标升序排列，保持视觉一致性
 * - 有向环中的节点（inDeg 始终 > 0）追加到末尾层
 */
function topoSortGroupChildren(children: Node[], edges: Edge[]): Node[][] {
  const childIds = new Set(children.map((n) => n.id));
  const inDeg = new Map<string, number>(children.map((n) => [n.id, 0]));
  const outAdj = new Map<string, string[]>(children.map((n) => [n.id, []]));

  for (const edge of edges) {
    if (childIds.has(edge.source) && childIds.has(edge.target)) {
      outAdj.get(edge.source)!.push(edge.target);
      inDeg.set(edge.target, (inDeg.get(edge.target) ?? 0) + 1);
    }
  }

  const idToNode = new Map(children.map((n) => [n.id, n]));
  const sortByX = (ids: string[]) =>
    ids.map((id) => idToNode.get(id)!).sort((a, b) => a.position.x - b.position.x);

  const layers: Node[][] = [];
  const visited = new Set<string>();

  let frontier = sortByX(
    children.filter((n) => (inDeg.get(n.id) ?? 0) === 0).map((n) => n.id),
  );

  while (frontier.length > 0) {
    layers.push(frontier);
    frontier.forEach((n) => visited.add(n.id));

    const nextIds = new Set<string>();
    for (const node of frontier) {
      for (const neighbor of outAdj.get(node.id) ?? []) {
        if (visited.has(neighbor)) continue;
        const newDeg = (inDeg.get(neighbor) ?? 1) - 1;
        inDeg.set(neighbor, newDeg);
        if (newDeg === 0) nextIds.add(neighbor);
      }
    }
    frontier = sortByX([...nextIds]);
  }

  const cycleNodes = children
    .filter((n) => !visited.has(n.id))
    .sort((a, b) => a.position.x - b.position.x);
  if (cycleNodes.length > 0) layers.push(cycleNodes);

  return layers;
}


/**
 * 使用 dagre 对单个连通分量做水平分层布局（LR 方向）。
 * dagre 实现了完整的 Sugiyama 算法：层级分配 + 交叉最小化 + 坐标分配，
 * 能正确处理多前驱、扇出/扇入、菱形、跳边等复杂连线模式。
 */
function layoutComponent(
  component: Node[],
  edges: Edge[],
  getSz: (n: Node) => { width: number; height: number },
): {
  posMap: Map<string, { x: number; y: number }>;
  contentWidth: number;
  contentHeight: number;
} {
  const compEdges = edges.filter(
    (e) => component.some((n) => n.id === e.source) && component.some((n) => n.id === e.target),
  );

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: "LR",
    nodesep: LAYOUT_NODE_GAP,    // 同列节点间的垂直间距
    ranksep: LAYOUT_NODE_GAP,    // 列（层级）间的水平间距
    marginx: LAYOUT_PADDING,
    marginy: LAYOUT_PADDING + LAYOUT_EXTRA_TOP,
  });
  g.setDefaultEdgeLabel(() => ({}));

  for (const node of component) {
    const { width, height } = getSz(node);
    g.setNode(node.id, { width, height });
  }
  for (const edge of compEdges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  // dagre 返回节点中心坐标，React Flow 使用左上角坐标
  const posMap = new Map<string, { x: number; y: number }>();
  const TOP = LAYOUT_PADDING + LAYOUT_EXTRA_TOP;
  let contentWidth = 0;
  let contentHeight = 0;

  for (const node of component) {
    const dn = g.node(node.id);
    const { width, height } = getSz(node);
    const x = dn.x - width / 2;
    const y = dn.y - height / 2;
    posMap.set(node.id, { x, y });
    contentWidth = Math.max(contentWidth, x + width);
    contentHeight = Math.max(contentHeight, y + height - TOP);
  }

  return { posMap, contentWidth, contentHeight };
}


/**
 * 对分组内子节点应用布局，同时调整分组大小以容纳新布局。
 *
 * ### 宫格布局（grid）
 * - 有组内连线时：先拓扑排序（保证上游在前），再按 √N 列填格
 * - 无组内连线时：按当前坐标（先 y 后 x）排序后填格
 *
 * ### 水平布局（horizontal）
 * - 先检测连通分量，每个分量独立布局后垂直堆叠
 * - 每个分量内：拓扑分层 → barycenter 交叉最小化 → 两步居中坐标分配
 * - 无组内连线时：所有节点排成一行，垂直居中对齐
 */
export function applyGroupLayout(
  nodes: Node[],
  edges: Edge[],
  groupId: string,
  layout: GroupLayoutType,
): Node[] {
  const groupNode = nodes.find((n) => n.id === groupId && n.type === "groupNode");
  if (!groupNode) return nodes;

  const children = nodes.filter((n) => n.parentId === groupId && n.type !== "groupNode");
  if (children.length === 0) return nodes;

  const { positions: newPositions, contentWidth, contentHeight } =
    computeLayoutForChildren(children, edges, layout);

  const newGroupWidth = Math.max(contentWidth, GROUP_NODE_MIN_WIDTH);
  const newGroupHeight = Math.max(contentHeight, GROUP_NODE_MIN_HEIGHT);

  return nodes.map((node) => {
    if (node.id === groupId) {
      return { ...node, width: newGroupWidth, height: newGroupHeight };
    }
    const pos = newPositions.get(node.id);
    if (!pos) return node;
    return { ...node, position: pos };
  });
}


// ─── 画布级自动整理（dagre LR 布局）─────────────────────────────────────────

/**
 * 对画布内所有顶层节点做一次 dagre 水平布局整理。
 * - 仅移动顶层节点（无 parentId 的节点），group 内子节点保持相对位置不变（随父组平移）
 * - 跨 group 的边会被折叠到 group 级别参与布局计算
 * - 返回新的 nodes 数组，调用方用 setNodes 应用并配合 CSS transition 做动画
 */
export function applyCanvasLayout(nodes: Node[], edges: Edge[]): Node[] {
  const topLevelNodes = nodes.filter((n) => !n.parentId);
  if (topLevelNodes.length === 0) return nodes;

  const topLevelIds = new Set(topLevelNodes.map((n) => n.id));

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: "LR",
    nodesep: 80,
    ranksep: 120,
    marginx: 60,
    marginy: 60,
  });
  g.setDefaultEdgeLabel(() => ({}));

  for (const node of topLevelNodes) {
    const width =
      node.measured?.width ?? (typeof node.width === "number" ? node.width : NODE_DEFAULT_WIDTH);
    const height =
      node.measured?.height ??
      (typeof node.height === "number" ? node.height : NODE_DEFAULT_HEIGHT);
    g.setNode(node.id, { width, height });
  }

  // 将 group 子节点的边折叠到其顶层父 group
  const getTopLevelId = (nodeId: string): string | null => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    if (!node.parentId) return topLevelIds.has(node.id) ? node.id : null;
    return topLevelIds.has(node.parentId) ? node.parentId : null;
  };

  const addedEdges = new Set<string>();
  for (const edge of edges) {
    const src = getTopLevelId(edge.source);
    const tgt = getTopLevelId(edge.target);
    if (!src || !tgt || src === tgt) continue;
    const key = `${src}→${tgt}`;
    if (!addedEdges.has(key)) {
      addedEdges.add(key);
      g.setEdge(src, tgt);
    }
  }

  dagre.layout(g);

  return nodes.map((node) => {
    if (node.parentId) return node; // group 子节点不动
    const dn = g.node(node.id);
    if (!dn) return node;
    const width =
      node.measured?.width ?? (typeof node.width === "number" ? node.width : NODE_DEFAULT_WIDTH);
    const height =
      node.measured?.height ??
      (typeof node.height === "number" ? node.height : NODE_DEFAULT_HEIGHT);
    return {
      ...node,
      position: { x: dn.x - width / 2, y: dn.y - height / 2 },
    };
  });
}

export function ungroupNode(nodes: Node[], groupId: string): Node[] {
  const groupNode = nodes.find((n) => n.id === groupId && isGroupNode(n));
  if (!groupNode) return nodes;

  return nodes
    .filter((node) => node.id !== groupId)
    .map((node) => {
      if (node.parentId !== groupId) return node;

      const updated: Node = {
        ...node,
        selected: false,
        parentId: undefined,
        extent: undefined,
        position: {
          x: groupNode.position.x + node.position.x,
          y: groupNode.position.y + node.position.y,
        },
      };

      return updated;
    });
}

