import { registerActionHandler } from "../registry";
import type { ActionHandler } from "../types";
import { ACTION_SCHEMA_VERSION } from "../types";

/**
 * Protocol reserve only — user "加入画布" uses canvas-placement API, not this Action.
 */
export const addArtifactToCanvasHandler: ActionHandler = {
  type: "add_artifact_to_canvas",
  schemaVersion: ACTION_SCHEMA_VERSION,
  allowAuto: false,
  async execute() {
    return {
      status: "failed",
      error: {
        code: "PROTOCOL_RESERVE",
        message: "请使用对话中的「加入画布」按钮，不经此 Action 执行",
      },
    };
  },
};

registerActionHandler(addArtifactToCanvasHandler);
