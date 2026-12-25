import type { CSSProperties } from "react";
import type { Node } from "@xyflow/react";

/** 标题页签色板。顺序与节点上的设置浮层一致。 */
export const TITLE_TAG_COLORS = [
  { id: "cyan", color: "#2ee0d0", label: "青绿色" },
  { id: "blue", color: "#5b8cff", label: "蓝色" },
  { id: "purple", color: "#b57cff", label: "紫色" },
  { id: "orange", color: "#ff8f3a", label: "橙色" },
  { id: "yellow", color: "#f5c542", label: "黄色" },
] as const;

export type TitleTagColorId = (typeof TITLE_TAG_COLORS)[number]["id"];

const TITLE_TAG_COLOR_IDS = new Set<string>(TITLE_TAG_COLORS.map((item) => item.id));

export function readTitleTagColorId(raw: unknown): TitleTagColorId | null {
  if (typeof raw !== "string" || raw === "" || !TITLE_TAG_COLOR_IDS.has(raw)) return null;
  return raw as TitleTagColorId;
}

/**
 * 颜色从旧到新。带 titleTagColorAt 的排在没有时间的后面，
 * 这样新设的颜色在倒序展示时压在最上面，刷新后顺序还在。
 */
export function orderTitleTagColors(
  nodes: Array<{ data?: unknown }>,
): TitleTagColorId[] {
  const firstSeen = new Map<TitleTagColorId, number>();
  const earliestAt = new Map<TitleTagColorId, number>();
  nodes.forEach((node, index) => {
    if (!node.data || typeof node.data !== "object") return;
    const record = node.data as Record<string, unknown>;
    const id = readTitleTagColorId(record.titleTagColor);
    if (!id) return;
    if (!firstSeen.has(id)) firstSeen.set(id, index);
    const at = record.titleTagColorAt;
    if (typeof at === "number" && Number.isFinite(at)) {
      const previous = earliestAt.get(id);
      if (previous == null || at < previous) earliestAt.set(id, at);
    }
  });
  return [...firstSeen.keys()].sort((a, b) => {
    const aAt = earliestAt.get(a);
    const bAt = earliestAt.get(b);
    if (aAt != null && bAt != null && aAt !== bAt) return aAt - bAt;
    if (aAt != null && bAt == null) return 1;
    if (aAt == null && bAt != null) return -1;
    return (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0);
  });
}

const TITLE_TAG_LIT_CLASS = /\btitle-tag-lit\b/g;

/** 高亮只画在 DOM 上。写进节点 class/style 会被画布 setNodes 带回本地状态。 */
export function stripTitleTagLit(nodes: Node[]): Node[] {
  let changed = false;
  const next = nodes.map((node) => {
    const rawClass = node.className ?? "";
    const hasClass = TITLE_TAG_LIT_CLASS.test(rawClass);
    TITLE_TAG_LIT_CLASS.lastIndex = 0;
    const style = node.style as (CSSProperties & Record<string, unknown>) | undefined;
    const hasVar =
      !!style && Object.prototype.hasOwnProperty.call(style, "--title-tag-lit-color");
    if (!hasClass && !hasVar) return node;
    changed = true;
    const className = rawClass.replace(TITLE_TAG_LIT_CLASS, " ").replace(/\s+/g, " ").trim();
    let nextStyle: CSSProperties | undefined = style;
    if (hasVar && style) {
      const rest = { ...style };
      delete rest["--title-tag-lit-color"];
      nextStyle = Object.keys(rest).length > 0 ? rest : undefined;
    }
    return {
      ...node,
      className: className || undefined,
      style: nextStyle,
    };
  });
  return changed ? next : nodes;
}
