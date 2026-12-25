import { registerActionHandler } from "../registry";
import type { ActionHandler, FormalAction, ActionExecutionContext } from "../types";
import { ACTION_SCHEMA_VERSION } from "../types";

export const updateNodeContentHandler: ActionHandler = {
  type: "update_node_content",
  schemaVersion: ACTION_SCHEMA_VERSION,
  allowAuto: true,
  async execute(action: FormalAction, ctx: ActionExecutionContext) {
    if (action.canvasId && action.canvasId !== ctx.getCurrentCanvasId()) {
      return {
        status: "deferred",
        deferReport: true,
        error: { code: "CANVAS_MISMATCH", message: "画布已切换，无法在此画布执行" },
      };
    }
    if (!ctx.isRunActive()) {
      return {
        status: "cancelled",
        error: { code: "RUN_INACTIVE", message: "Run 已结束或已取消" },
      };
    }
    const nodeId = String(action.payload.nodeId ?? "");
    const patch = action.payload.contentPatch as { text?: string } | undefined;
    if (!nodeId || !patch?.text) {
      return {
        status: "failed",
        error: { code: "INVALID_PAYLOAD", message: "缺少 nodeId 或 contentPatch.text" },
      };
    }
    const node = ctx.host.findNode(nodeId);
    if (!node) {
      return {
        status: "failed",
        error: { code: "NODE_NOT_FOUND", message: "目标节点不存在" },
      };
    }
    if (node.type && node.type !== "textNode") {
      return {
        status: "failed",
        error: { code: "NODE_TYPE_MISMATCH", message: "仅允许更新文本节点" },
      };
    }
    try {
      await ctx.host.updateTextNode({
        nodeId,
        text: String(patch.text).slice(0, 8000),
        idempotencyKey: action.idempotencyKey,
      });
      return {
        status: "succeeded",
        result: { nodeId, summary: { updated: true } },
      };
    } catch (err) {
      return {
        status: "failed",
        error: {
          code: "UPDATE_NODE_FAILED",
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  },
};

registerActionHandler(updateNodeContentHandler);
