import { registerActionHandler } from "../registry";
import type { ActionHandler, FormalAction, ActionExecutionContext } from "../types";
import { ACTION_SCHEMA_VERSION } from "../types";

function parseCreatePayload(payload: Record<string, unknown>) {
  if (payload.nodeType !== "textNode") {
    throw new Error("一期仅支持创建 textNode");
  }
  const content = payload.content as { name?: string; text?: string } | undefined;
  if (!content?.text || !content?.name) {
    throw new Error("create_node 缺少 content.name/text");
  }
  return {
    name: String(content.name).slice(0, 200),
    text: String(content.text).slice(0, 8000),
  };
}

export const createNodeHandler: ActionHandler = {
  type: "create_node",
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
    try {
      const content = parseCreatePayload(action.payload);
      const { nodeId } = await ctx.host.addTextNode({
        ...content,
        idempotencyKey: action.idempotencyKey,
      });
      return {
        status: "succeeded",
        result: {
          nodeId,
          summary: { nodeType: "textNode", name: content.name },
        },
      };
    } catch (err) {
      return {
        status: "failed",
        error: {
          code: "CREATE_NODE_FAILED",
          message: err instanceof Error ? err.message : String(err),
          retryable: true,
        },
      };
    }
  },
};

registerActionHandler(createNodeHandler);
