import { getNodeTypeDefaultName, type NodeType } from "@canvas/lib/flow/constants";

type NamedNode = {
  type?: string | null;
  data?: { name?: unknown };
};

/** 英文等纯 ASCII 名称用空格；中文直接拼接。名称本身以数字结尾时加空格，避免「导演模式2.0」变成「导演模式2.01」。 */
export function formatDefaultNodeName(label: string, index: number): string {
  const spaced = /\d$/.test(label) || /^[\u0000-\u007F]+$/.test(label);
  return spaced ? `${label} ${index}` : `${label}${index}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 在已有名称里找「标签 + 序号」。序号取当前最大值再加一，不补中间空号。
 * 同时认「图片1」和「图片 1」，避免中英文历史名称互相撞号。
 */
export function nextSequentialLabel(label: string, existingNames: readonly string[]): string {
  const pattern = new RegExp(`^${escapeRegExp(label)} ?(\\d+)$`);
  let max = 0;
  for (const name of existingNames) {
    const match = pattern.exec(name.trim());
    if (!match) continue;
    const index = Number(match[1]);
    if (Number.isSafeInteger(index) && index > max) max = index;
  }
  return formatDefaultNodeName(label, max + 1);
}

export function nodeNamesOfType(nodes: readonly NamedNode[], nodeType: string): string[] {
  const names: string[] = [];
  for (const node of nodes) {
    if (node.type !== nodeType) continue;
    const name = node.data?.name;
    if (typeof name === "string" && name.trim()) names.push(name);
  }
  return names;
}

export function nextDefaultNodeName(nodeType: NodeType, existingNames: readonly string[]): string {
  return nextSequentialLabel(getNodeTypeDefaultName(nodeType), existingNames);
}

/**
 * 没有自定义名称，或名称仍是类型默认名时，返回下一个序号名。
 * 已有自定义名称时返回 null，调用方保持原名。
 */
export function resolveSequentialNodeName(
  nodeType: NodeType,
  explicitName: unknown,
  existingNames: readonly string[],
): string | null {
  const explicit = typeof explicitName === "string" ? explicitName.trim() : "";
  const label = getNodeTypeDefaultName(nodeType);
  if (explicit && explicit !== label) return null;
  return nextDefaultNodeName(nodeType, existingNames);
}
