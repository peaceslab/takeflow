import { registerActionHandler } from "../registry";
import type { ActionHandler, FormalAction, ActionExecutionContext } from "../types";
import { ACTION_SCHEMA_VERSION } from "../types";
import {
  getGenerationFact,
  saveGenerationFact,
  resolveAgentClientUserId,
} from "../generation-facts";
import { classifyGenerateImageError } from "../classify-generate-error";
import { getAsset } from "@canvas/lib/api/assets";
import type { Asset } from "@canvas/types/asset";
import {
  buildAgentVideoRequestPayload,
  resolveOrderedVideoSourceAssets,
  type ResolvedVideoAssetRecord,
  type VideoSourceAsset,
} from "../video-request-builder";
import { sanitizeGenerationSnapshotParameters } from "@canvas/lib/agent/generation-snapshot";

/**
 * Agent pipeline stores canonical fields on `parameters`.
 * Older drafts used `options`; merge both, prefer `parameters`.
 */
export function resolveGenerateVideoOptions(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const fromOptions =
    payload.options && typeof payload.options === "object" && !Array.isArray(payload.options)
      ? (payload.options as Record<string, unknown>)
      : {};
  const fromParameters =
    payload.parameters &&
    typeof payload.parameters === "object" &&
    !Array.isArray(payload.parameters)
      ? (payload.parameters as Record<string, unknown>)
      : {};
  return { ...fromOptions, ...fromParameters };
}

function normalizeAssetFileType(fileType: unknown): string | null {
  if (typeof fileType !== "string") return null;
  const normalized = fileType.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Fetch authority records for video Action sourceAssets.
 * Fail-closed on id / file_type / url mismatch. Never trusts Action-embedded URLs.
 */
export async function resolveVideoAssetsFromApi(
  sourceAssets: VideoSourceAsset[],
  fetchAsset: typeof getAsset = getAsset,
): Promise<ResolvedVideoAssetRecord[]> {
  const resolved: ResolvedVideoAssetRecord[] = [];
  for (const source of sourceAssets) {
    const asset: Asset = await fetchAsset(source.assetId);
    if (asset.id !== source.assetId) {
      throw new Error(`素材身份不一致：期望 ${source.assetId}`);
    }
    const fileType = normalizeAssetFileType(asset.file_type);
    if (fileType !== source.mediaType) {
      throw new Error(
        `素材 ${source.assetId} 类型不匹配：期望 ${source.mediaType}，实际 ${fileType ?? "unknown"}`,
      );
    }
    if (typeof asset.oss_url !== "string" || !asset.oss_url.trim()) {
      throw new Error(`素材 ${source.assetId} 缺少可访问 URL`);
    }
    resolved.push({
      id: asset.id,
      file_type: fileType,
      url: asset.oss_url.trim(),
      duration: typeof asset.duration === "number" ? asset.duration : null,
    });
  }
  return resolved;
}

/**
 * generate_video — save a canvas video node, then submit the task on that node.
 * Uses Action modelId (session video model fallback).
 */
export const generateVideoHandler: ActionHandler = {
  type: "generate_video",
  schemaVersion: ACTION_SCHEMA_VERSION,
  allowAuto: true,
  async execute(action: FormalAction, ctx: ActionExecutionContext) {
    if (action.canvasId && action.canvasId !== ctx.getCurrentCanvasId()) {
      return {
        status: "deferred",
        deferReport: true,
        error: {
          code: "CANVAS_MISMATCH",
          message: "画布已切换，无法在此画布执行",
          retryable: false,
        },
      };
    }
    if (!ctx.isRunActive()) {
      return {
        status: "cancelled",
        error: { code: "RUN_INACTIVE", message: "Run 已结束或已取消", retryable: false },
      };
    }

    const userId = ctx.userId ?? resolveAgentClientUserId();
    const canvasId = action.canvasId ?? ctx.getCurrentCanvasId();
    if (!userId) {
      return {
        status: "failed",
        error: {
          code: "USER_MISSING",
          message: "缺少用户身份，无法安全执行生成",
          retryable: false,
        },
      };
    }

    const scope = {
      userId,
      runId: action.runId,
      actionId: action.actionId,
      canvasId,
      idempotencyKey: action.idempotencyKey,
    };

    const existing = getGenerationFact(scope);
    if (existing?.status === "unknown" && !existing.taskId) {
      return {
        status: "unknown",
        error: {
          code: "RESULT_UNKNOWN",
          message: "上次生成结果未知，请先查询结果，勿直接重复提交",
          retryable: false,
        },
      };
    }
    if (existing?.taskId) {
      return {
        status: "succeeded",
        result: {
          externalTaskId: existing.taskId,
          ...(existing.nodeId ? { nodeId: existing.nodeId } : {}),
          ...(existing.generationSnapshot
            ? { generationSnapshot: existing.generationSnapshot }
            : {}),
          summary: { destination: "canvas_node", recovered: true },
        },
      };
    }
    if (existing?.status === "node_created" && !existing.nodeId) {
      return {
        status: "unknown",
        error: {
          code: "RESULT_UNKNOWN",
          message: "上次生成结果未知，请先查询结果，勿直接重复提交",
          retryable: false,
        },
      };
    }

    const modelId =
      typeof action.payload.modelId === "string" && action.payload.modelId
        ? action.payload.modelId
        : ctx.videoModelId;
    if (!modelId) {
      return {
        status: "failed",
        error: {
          code: "MODEL_MISSING",
          message: "缺少视频模型，无法生成",
          retryable: false,
        },
      };
    }
    const prompt = String(action.payload.prompt ?? "");

    const sources = resolveOrderedVideoSourceAssets(action.payload);
    if (!sources.ok) {
      return {
        status: "failed",
        error: {
          code: "INVALID_PAYLOAD",
          message: sources.message,
          retryable: false,
        },
      };
    }
    // Text-to-video must carry a prompt; modes with source assets may rely on media alone.
    if (sources.mode === "text-to-video" && !prompt.trim()) {
      return {
        status: "failed",
        error: {
          code: "INVALID_PAYLOAD",
          message: "缺少 prompt",
          retryable: false,
        },
      };
    }

    let resolvedAssets: ResolvedVideoAssetRecord[] = [];
    if (sources.sourceAssets.length > 0) {
      try {
        const fetchAsset = ctx.fetchAsset ?? getAsset;
        resolvedAssets = await resolveVideoAssetsFromApi(sources.sourceAssets, fetchAsset);
      } catch (err) {
        const message = err instanceof Error ? err.message : "参考素材校验失败";
        return {
          status: "failed",
          error: {
            code: "INVALID_PAYLOAD",
            message,
            retryable: false,
          },
        };
      }
    }

    const parameters = resolveGenerateVideoOptions(action.payload);

    let request;
    try {
      request = buildAgentVideoRequestPayload({
        mode: sources.mode,
        parameters,
        sourceAssets: sources.sourceAssets,
        resolvedAssets,
        defaultHasSound: ctx.resolveVideoSoundDefault?.(modelId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "视频请求构造失败";
      return {
        status: "failed",
        error: {
          code: "INVALID_PAYLOAD",
          message,
          retryable: false,
        },
      };
    }
    const generationSnapshot = {
      schemaVersion: "1.0" as const,
      mediaType: "video" as const,
      capabilityId: "generate_video" as const,
      prompt: prompt.slice(0, 8000),
      modelId,
      mode: request.mode,
      parameters: sanitizeGenerationSnapshotParameters({
        ...parameters,
        aspectRatio: request.aspectRatio,
        durationSeconds: request.duration,
        resolution: request.resolution,
        hasSound: request.hasSound,
      }),
      sourceAssets: sources.sourceAssets,
    };

    let nodeId = existing?.nodeId ?? null;
    if (!existing?.taskId && existing?.status !== "node_created") {
      const created = await ctx.host.createGeneratingMediaNode({
        mediaType: "video",
        idempotencyKey: action.idempotencyKey,
        generationData: generationSnapshot,
        shotTitle:
          typeof action.payload.shotTitle === "string" ? action.payload.shotTitle : undefined,
      });
      if (!created.ok) {
        return {
          status: "failed",
          error: { code: "CANVAS_SAVE_FAILED", message: "保存失败", retryable: true },
          result: created.nodeId ? { nodeId: created.nodeId } : null,
        };
      }
      nodeId = created.nodeId;
      saveGenerationFact({
        ...scope,
        taskId: null,
        nodeId,
        generationSnapshot,
        status: "node_created",
        updatedAt: new Date().toISOString(),
      });
    }
    if (!nodeId) {
      return {
        status: "unknown",
        error: {
          code: "RESULT_UNKNOWN",
          message: "上次生成结果未知，请先查询结果，勿直接重复提交",
          retryable: false,
        },
      };
    }

    try {
      const { taskId } = await ctx.host.generateVideoOnNode({
        nodeId,
        modelId,
        prompt: prompt.slice(0, 8000),
        ...request,
        idempotencyKey: action.idempotencyKey,
      });
      saveGenerationFact({
        ...scope,
        taskId,
        nodeId,
        generationSnapshot,
        status: "submitted",
        updatedAt: new Date().toISOString(),
      });
      await ctx.host.bindMediaNodeTask({ nodeId, taskId });
      return {
        status: "succeeded",
        result: {
          externalTaskId: taskId,
          nodeId,
          generationSnapshot,
          summary: {
            destination: "canvas_node",
            mode: sources.mode,
            sourceAssetCount: sources.sourceAssets.length,
          },
        },
      };
    } catch (err) {
      const again = getGenerationFact(scope);
      if (again?.taskId) {
        return {
          status: "succeeded",
          result: {
            externalTaskId: again.taskId,
            ...(again.nodeId ? { nodeId: again.nodeId } : { nodeId }),
            ...(again.generationSnapshot
              ? { generationSnapshot: again.generationSnapshot }
              : {}),
            summary: { destination: "canvas_node", recovered: true },
          },
        };
      }

      const classified = classifyGenerateImageError(err);
      if (classified.kind === "definite_failure") {
        await ctx.host.markMediaNodeFailed({ nodeId, error: classified.message });
        return {
          status: "failed",
          error: {
            code: classified.code,
            message: classified.message,
            retryable: classified.retryable,
          },
          result: { nodeId },
        };
      }

      saveGenerationFact({
        ...scope,
        taskId: null,
        nodeId,
        generationSnapshot,
        status: "unknown",
        updatedAt: new Date().toISOString(),
      });
      return {
        status: "unknown",
        error: {
          code: classified.code,
          message: `${classified.message}。请查询结果，勿直接重复执行。`,
          retryable: false,
        },
      };
    }
  },
};

registerActionHandler(generateVideoHandler);
