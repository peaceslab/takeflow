import type { Node } from "@xyflow/react";
import type {
  CanvasContextV1,
  CanvasSelectedNode,
} from "@canvas/lib/api/agent/types";
import { extractTextNodePlainText } from "@canvas/lib/flow/textNodeRichText";
import { resolveCanvasNodeType } from "@canvas/lib/agent/canvas-node-type";
import { parseMediaObjects } from "@canvas/lib/result-parser";

/** Mirror china-digital-agent Canvas Context 1.0 limits. */
export const CANVAS_CONTEXT_LIMITS = {
  maxSelectedNodes: 20,
  maxNameChars: 200,
  maxContentSummaryChars: 2_000,
  maxAssetRefsPerNode: 10,
  maxNodeJsonBytes: 4_000,
  maxTotalJsonBytes: 32_000,
  maxCanvasNameChars: 200,
} as const;

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function truncateChars(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max);
}

function extractName(data: Record<string, unknown>): string {
  const candidates = [data.name, data.title, data.label];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return "未命名节点";
}

/**
 * Content summary for Canvas Context admission.
 * `textNode` uses authoritative body (`data.result`, else richText→plain).
 * Other node types keep narrow legacy fields — never guess via `result`/`richText`.
 */
function extractContentSummary(
  rawNodeType: string | undefined,
  data: Record<string, unknown>,
): string {
  if (rawNodeType === "textNode") {
    return extractTextNodePlainText(data);
  }

  const content = data.content;
  if (typeof content === "string") return content;
  if (content && typeof content === "object") {
    const c = content as Record<string, unknown>;
    if (typeof c.text === "string") return c.text;
    if (typeof c.prompt === "string") return c.prompt;
    try {
      return JSON.stringify(content);
    } catch {
      return "";
    }
  }
  if (typeof data.prompt === "string") return data.prompt;
  if (typeof data.text === "string") return data.text;
  return "";
}

/**
 * Asset refs in declaration order, deduped.
 * `data.result` media objects are the authoritative ids for upload/generate
 * nodes, which never mirror them into a separate `assetId` field.
 */
function extractAssetRefs(data: Record<string, unknown>): CanvasSelectedNode["assetRefs"] {
  const refs: CanvasSelectedNode["assetRefs"] = [];
  const seen = new Set<string>();
  const push = (id: unknown) => {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return;
    if (seen.has(id)) return;
    seen.add(id);
    refs.push({ assetId: id });
  };
  push(data.assetId);
  if (Array.isArray(data.assetIds)) {
    for (const id of data.assetIds) push(id);
  }
  if (Array.isArray(data.assetRefs)) {
    for (const ref of data.assetRefs) {
      if (ref && typeof ref === "object") {
        push((ref as { assetId?: unknown }).assetId);
      }
    }
  }
  if (typeof data.result === "string") {
    for (const media of parseMediaObjects(data.result)) {
      push(media.assetId);
    }
  }
  return refs.slice(0, CANVAS_CONTEXT_LIMITS.maxAssetRefsPerNode);
}

function shrinkNode(node: CanvasSelectedNode): CanvasSelectedNode {
  let next = { ...node };
  while (utf8Bytes(JSON.stringify(next)) > CANVAS_CONTEXT_LIMITS.maxNodeJsonBytes) {
    if (next.contentSummary.length > 64) {
      next = {
        ...next,
        contentSummary: next.contentSummary.slice(
          0,
          Math.floor(next.contentSummary.length * 0.7),
        ),
      };
      continue;
    }
    if (next.assetRefs.length) {
      next = { ...next, assetRefs: next.assetRefs.slice(0, -1) };
      continue;
    }
    next = { ...next, contentSummary: "" };
    break;
  }
  return next;
}

/**
 * Collect Canvas Context 1.0 from React Flow selected nodes only.
 * No edges/positions; no DB refetch.
 *
 * S1+: Create Run should prefer composer draft nodes via
 * `canvasContextFromDraftNodes` — do not re-derive from live selection at send time.
 */
export function collectCanvasContext(params: {
  canvasId: string;
  canvasName: string;
  nodes: Node[];
  capturedAt?: string;
}): CanvasContextV1 {
  const selected = params.nodes.filter((n) => n.selected).slice(0, CANVAS_CONTEXT_LIMITS.maxSelectedNodes);

  const selectedNodes: CanvasSelectedNode[] = selected.map((n) => {
    const data = (n.data ?? {}) as Record<string, unknown>;
    const rawType = typeof n.type === "string" ? n.type : undefined;
    const mapped: CanvasSelectedNode = {
      nodeId: String(n.id).slice(0, 128),
      nodeType: resolveCanvasNodeType(rawType, data),
      name: truncateChars(extractName(data), CANVAS_CONTEXT_LIMITS.maxNameChars),
      contentSummary: truncateChars(
        extractContentSummary(rawType, data),
        CANVAS_CONTEXT_LIMITS.maxContentSummaryChars,
      ),
      assetRefs: extractAssetRefs(data),
    };
    return shrinkNode(mapped);
  });

  let context: CanvasContextV1 = {
    schemaVersion: "1.0",
    canvasId: params.canvasId,
    canvasName: truncateChars(params.canvasName || "未命名画布", CANVAS_CONTEXT_LIMITS.maxCanvasNameChars),
    capturedAt: params.capturedAt ?? new Date().toISOString(),
    selectedNodes,
  };

  while (utf8Bytes(JSON.stringify(context)) > CANVAS_CONTEXT_LIMITS.maxTotalJsonBytes) {
    if (context.selectedNodes.length === 0) break;
    const nodes = [...context.selectedNodes];
    const last = nodes[nodes.length - 1];
    if (last.contentSummary.length > 32) {
      nodes[nodes.length - 1] = {
        ...last,
        contentSummary: last.contentSummary.slice(0, Math.floor(last.contentSummary.length * 0.6)),
      };
    } else {
      nodes.pop();
    }
    context = { ...context, selectedNodes: nodes };
  }

  return context;
}
