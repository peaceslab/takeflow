import { buildArtifactResultIdempotencyKey } from "@canvas/lib/agent/artifact-result-key";

export function resolveTaskFailureMessage(task: {
  status?: string | null;
  error?: string | null;
}): string {
  const text = typeof task.error === "string" ? task.error.trim().slice(0, 2000) : "";
  if (text) return text;
  return task.status === "cancelled" ? "生成已取消" : "生成失败";
}

/**
 * 保存失败后是否还保留节点。
 * flush 回滚通过 setNodes 异步生效，同一轮里 getNodes() 仍可能看到刚删掉的节点。
 * 只要发生过回滚，就不能再把该节点标失败，否则补丁会把它写回来。
 */
export function resolveCanvasSaveFailureNodeId(input: {
  nodeId: string;
  rolledBack: boolean;
  nodeStillPresent: boolean;
}): string | null {
  if (input.rolledBack || !input.nodeStillPresent) return null;
  return input.nodeId;
}

/** New failures keep the task text. Older cards without errorMessage keep the media-specific copy. */
export function resolveArtifactCardFailureCopy(input: {
  errorMessage?: string | null;
  isVideo: boolean;
}): string {
  if (typeof input.errorMessage === "string" && input.errorMessage.trim()) {
    return input.errorMessage.trim();
  }
  return input.isVideo ? "视频生成失败" : "图片生成失败";
}

export function shouldOfferManualCanvasPlacement(artifact: {
  generationNodeId?: string | null;
  status?: string | null;
  addedToNodeId?: string | null;
}): "add" | "added" | "none" {
  if (artifact.generationNodeId) return "none";
  if (artifact.addedToNodeId) return "added";
  if (artifact.status === "ready") return "add";
  return "none";
}

export function canLocateGenerationNode(input: {
  generationNodeId?: string | null;
  artifactCanvasId?: string | null;
  currentCanvasId: string;
  nodeExists: boolean;
}): boolean {
  if (!input.generationNodeId) return false;
  if (input.artifactCanvasId && input.artifactCanvasId !== input.currentCanvasId) {
    return false;
  }
  return input.nodeExists;
}

/** Failed/cancelled task → Artifact result body. Cancelled is reported as failed. */
export function buildFailedArtifactResultBody(input: {
  artifactId: string;
  generationTaskId: string;
  sourceUpdatedAt: string;
  task: { status?: string | null; error?: string | null };
}) {
  const status = input.task.status;
  return {
    schemaVersion: "1.0" as const,
    resultIdempotencyKey: buildArtifactResultIdempotencyKey({
      artifactId: input.artifactId,
      generationTaskId: input.generationTaskId,
      status: "failed",
    }),
    status: "failed" as const,
    generationTaskId: input.generationTaskId,
    sourceUpdatedAt: input.sourceUpdatedAt,
    error: {
      message: resolveTaskFailureMessage({ status, error: input.task.error }),
    },
  };
}
