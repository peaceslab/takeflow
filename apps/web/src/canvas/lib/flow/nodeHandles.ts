import { Position, type Node } from "@xyflow/react";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";

/**
 * 与 `.react-flow__handle` 的 6px 一致（Tailwind 预检是 border-box，边框算在里面）。
 * 左右锚点用 translate(±50%) 贴在节点边缘中点，所以坐标要留出半个圆点。
 */
const HANDLE_SIZE = 6;

/** 和 ReversePromptNode 里的默认宽高一致。 */
const REVERSE_PROMPT_WIDTH = 1100;
const REVERSE_PROMPT_HEIGHT = 720;

const SIDE_HANDLE_NODE_TYPES = new Set([
  "textNode",
  "imageNode",
  "videoNode",
  "audioNode",
  "uploadNode",
  "processedImageNode",
  "processedVideoNode",
  "processedAudioNode",
  "panoramaNode",
  "reversePromptNode",
]);

function positiveSize(value: unknown): number | undefined {
  const size = typeof value === "number" ? value : Number(value);
  return Number.isFinite(size) && size > 0 ? size : undefined;
}

function fallbackSize(type: string): { width: number; height: number } {
  if (type === "textNode") {
    return { width: NODE_DEFAULT_HEIGHT, height: NODE_DEFAULT_HEIGHT };
  }
  if (type === "reversePromptNode") {
    return { width: REVERSE_PROMPT_WIDTH, height: REVERSE_PROMPT_HEIGHT };
  }
  return { width: NODE_DEFAULT_WIDTH, height: NODE_DEFAULT_HEIGHT };
}

/** 有左右连接点的节点尺寸。分组等不连线的节点返回 null。 */
export function resolveConnectableNodeSize(
  node: Pick<Node, "type" | "width" | "height">,
): { width: number; height: number } | null {
  if (!node.type || !SIDE_HANDLE_NODE_TYPES.has(node.type)) return null;
  const fallback = fallbackSize(node.type);
  return {
    width: positiveSize(node.width) ?? fallback.width,
    height: positiveSize(node.height) ?? fallback.height,
  };
}

export function buildSideHandles(width: number, height: number) {
  const half = HANDLE_SIZE / 2;
  const y = height / 2 - half;
  return [
    {
      id: "in",
      type: "target" as const,
      position: Position.Left,
      x: -half,
      y,
      width: HANDLE_SIZE,
      height: HANDLE_SIZE,
    },
    {
      id: "out",
      type: "source" as const,
      position: Position.Right,
      x: width - half,
      y,
      width: HANDLE_SIZE,
      height: HANDLE_SIZE,
    },
  ];
}

function sameHandles(current: Node["handles"], next: ReturnType<typeof buildSideHandles>): boolean {
  if (!current || current.length !== next.length) return false;
  return next.every((handle, index) => {
    const item = current[index];
    return (
      item?.id === handle.id &&
      item.type === handle.type &&
      item.position === handle.position &&
      item.x === handle.x &&
      item.y === handle.y &&
      item.width === handle.width &&
      item.height === handle.height
    );
  });
}

/**
 * 把左右连接点坐标写到节点上，画布插件第一次就知道圆点在哪，不用先把屏幕外的节点画出来量。
 * 已有宽高的旧节点直接用；没有的用和组件相同的默认尺寸。不写回数据库。
 */
export function withConnectionHandles<T extends Node>(node: T): T {
  const size = resolveConnectableNodeSize(node);
  if (!size) return node;
  const handles = buildSideHandles(size.width, size.height);
  const widthMissing = positiveSize(node.width) == null;
  const heightMissing = positiveSize(node.height) == null;
  if (sameHandles(node.handles, handles) && !widthMissing && !heightMissing) return node;
  return {
    ...node,
    ...(widthMissing ? { width: size.width } : {}),
    ...(heightMissing ? { height: size.height } : {}),
    handles,
  };
}
