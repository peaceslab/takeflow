/** 展开结果与主节点、以及结果之间的间距。 */
export const EXPANDED_RESULT_SPACING_PX = 10;

/** 挂在节点根上，让下方浮层在原有间距之外再让出环绕结果的高度。 */
export const EXPANDED_BOTTOM_CLEARANCE_VAR = "--expanded-bottom-clearance";

export type ExpandedResultOffset = {
  col: number;
  row: number;
};

/**
 * 第 1 个结果留在节点本体。其余按顺时针绕圈铺开：
 * 上、右上、右、右下、下、左下、左、左上，圈满后再向外一圈。
 * resultNumber 从 1 开始。
 */
export function getExpandedResultOffset(resultNumber: number): ExpandedResultOffset {
  if (resultNumber < 2) return { col: 0, row: 0 };

  const slot = resultNumber - 2;
  let ring = 1;
  let consumed = 0;

  while (consumed + ring * 8 <= slot) {
    consumed += ring * 8;
    ring += 1;
  }

  return cellOnRing(ring, slot - consumed);
}

/** 未就位时叠在节点原点，就位后平移到环绕格。百分比相对结果卡片自身。 */
export function getExpandedResultTransform(
  resultNumber: number,
  placed: boolean,
  spacing = EXPANDED_RESULT_SPACING_PX,
): string {
  if (!placed) return "translate(0px, 0px)";
  const { col, row } = getExpandedResultOffset(resultNumber);
  return `translate(${axisOffset(col, spacing)}, ${axisOffset(row, spacing)})`;
}

export function getExpandedResultFrameStyle(resultNumber: number, placed: boolean) {
  return {
    left: 0,
    top: 0,
    zIndex: 0,
    transform: getExpandedResultTransform(resultNumber, placed),
    opacity: placed ? 1 : 0,
    transition: "opacity 0.3s ease-out, transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
    willChange: "transform, opacity",
    pointerEvents: placed ? ("auto" as const) : ("none" as const),
  };
}

/** 当前已展开结果里，最靠下那一圈的行号。没有向下延伸时为 0。 */
export function getExpandedResultMaxRow(resultCount: number): number {
  let maxRow = 0;
  for (let resultNumber = 2; resultNumber <= resultCount; resultNumber += 1) {
    maxRow = Math.max(maxRow, getExpandedResultOffset(resultNumber).row);
  }
  return maxRow;
}

/**
 * 节点下方浮层需要额外下移的距离，避免盖住正下方和底角的结果。
 * 仅在结果确实排到节点下方时返回非 0。
 */
export function getExpandedBottomClearancePx(
  resultCount: number,
  nodeHeight: number,
  active: boolean,
): number {
  if (!active || resultCount < 2 || nodeHeight <= 0) return 0;
  const maxRow = getExpandedResultMaxRow(resultCount);
  if (maxRow <= 0) return 0;
  return maxRow * (nodeHeight + EXPANDED_RESULT_SPACING_PX);
}

export function expandedBottomClearanceStyle(
  resultCount: number,
  nodeHeight: number,
  active: boolean,
): Record<string, string> {
  const clearance = getExpandedBottomClearancePx(resultCount, nodeHeight, active);
  if (clearance <= 0) return {};
  return { [EXPANDED_BOTTOM_CLEARANCE_VAR]: `${clearance}px` };
}

/** 保留浮层原有间距，并加上节点根声明的下方让位。 */
export function belowNodeAnchorMargin(base: string): string {
  return `calc(${base} + var(${EXPANDED_BOTTOM_CLEARANCE_VAR}, 0px))`;
}

function axisOffset(steps: number, spacing: number): string {
  if (steps === 0) return "0px";
  const percent = `${steps * 100}%`;
  const pixels = Math.abs(steps * spacing);
  if (steps > 0) return `calc(${percent} + ${pixels}px)`;
  return `calc(${percent} - ${pixels}px)`;
}

/** 顺时针：顶边中点出发，先向右。 */
function cellOnRing(ring: number, index: number): ExpandedResultOffset {
  let cursor = index;

  if (cursor <= ring) return { col: cursor, row: -ring };
  cursor -= ring + 1;

  if (cursor < ring * 2) return { col: ring, row: -ring + 1 + cursor };
  cursor -= ring * 2;

  if (cursor < ring * 2) return { col: ring - 1 - cursor, row: ring };
  cursor -= ring * 2;

  if (cursor < ring * 2) return { col: -ring, row: ring - 1 - cursor };
  cursor -= ring * 2;

  return { col: -ring + 1 + cursor, row: -ring };
}
