export type AtMentionChipAttrs = {
  type: string;
  url: string;
  /** 提交用标签，如「图1」「视频2」，序列化后是 @图1 */
  label: string;
  nodeId?: string;
  /** 仅用于弹窗和输入框展示的节点名称，不进入提交文本 */
  displayLabel?: string;
};

export type AtMentionSourceLike = {
  type: string;
  url: string;
  label: string;
  nodeId?: string;
  displayLabel?: string;
};

export type AtMentionChipAction =
  | { kind: "keep" }
  | { kind: "update"; attrs: AtMentionChipAttrs }
  | { kind: "delete" };

function displayLabelOf(value?: string): string {
  return value?.trim() ?? "";
}

function sameChip(a: AtMentionChipAttrs, b: AtMentionChipAttrs): boolean {
  return (
    a.url === b.url &&
    a.label === b.label &&
    a.type === b.type &&
    (a.nodeId || "") === (b.nodeId || "") &&
    displayLabelOf(a.displayLabel) === displayLabelOf(b.displayLabel)
  );
}

function attrsFromSource(
  src: AtMentionSourceLike,
  chip: AtMentionChipAttrs,
): AtMentionChipAttrs {
  return {
    type: src.type,
    url: src.url,
    label: src.label,
    nodeId: src.nodeId || chip.nodeId,
    displayLabel: displayLabelOf(src.displayLabel),
  };
}

function toAction(
  chip: AtMentionChipAttrs,
  src: AtMentionSourceLike,
): AtMentionChipAction {
  const next = attrsFromSource(src, chip);
  return sameChip(chip, next) ? { kind: "keep" } : { kind: "update", attrs: next };
}

/**
 * 同步 @ chip：优先 nodeId，其次 URL，再其次唯一的 type+label。
 *
 * 同一前置资源可以在文案里被 @ 多次（例如两个 @图2）。匹配成功即保留/更新，
 * 不按「一个 source 只能对应一颗 chip」消耗；只有完全对不上的过期 chip 才删除。
 *
 * urlConsumeIndex 仅用于同一 URL 对应多条 source 时按文档顺序选中；
 * usedSourceIndexes 保留调用签名，不再用于互斥消耗。
 */
export function resolveAtMentionChipAction(
  chip: AtMentionChipAttrs,
  sources: readonly AtMentionSourceLike[],
  urlConsumeIndex: Map<string, number>,
  _usedSourceIndexes?: Set<number>,
): AtMentionChipAction {
  if (chip.nodeId) {
    const src = sources.find((item) => item.nodeId === chip.nodeId);
    if (src) return toAction(chip, src);
  }

  const urlMatches = sources.filter((src) => src.url === chip.url);
  if (urlMatches.length > 0) {
    const consumeAt = urlConsumeIndex.get(chip.url) ?? 0;
    const src = urlMatches[Math.min(consumeAt, urlMatches.length - 1)];
    urlConsumeIndex.set(chip.url, consumeAt + 1);
    return toAction(chip, src);
  }

  const typeLabelMatches = sources.filter(
    (src) => src.type === chip.type && src.label === chip.label,
  );
  if (typeLabelMatches.length === 1) {
    return toAction(chip, typeLabelMatches[0]);
  }

  return { kind: "delete" };
}
