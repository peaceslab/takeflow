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
import { INPUT_IMAGES_MAX } from "@canvas/constants/generation.constants";
import { resolveImageReferenceMaxByProviderId } from "@canvas/lib/flow/imageReferenceLimit";
import type { Asset } from "@canvas/types/asset";
import { sanitizeGenerationSnapshotParameters } from "@canvas/lib/agent/generation-snapshot";

export type ImageGenerateMode = "text-to-image" | "image-to-image";

export type GenerationSourceAsset = {
  assetId: string;
  mediaType: "image" | "video" | "audio";
  role: string;
  order: number;
};

/**
 * Agent pipeline stores canonical fields on `parameters`.
 * Older drafts used `options`; merge both, prefer `parameters`.
 */
export function resolveGenerateImageOptions(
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

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((x): x is string => typeof x === "string" && x.length > 0)) {
    return null;
  }
  return value;
}

function parseSourceAssetsStrict(value: unknown): GenerationSourceAsset[] | null {
  if (!Array.isArray(value)) return null;
  const out: GenerationSourceAsset[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    if (typeof row.assetId !== "string" || !row.assetId) return null;
    if (row.mediaType !== "image" && row.mediaType !== "video" && row.mediaType !== "audio") {
      return null;
    }
    if (typeof row.role !== "string" || typeof row.order !== "number" || !Number.isFinite(row.order)) {
      return null;
    }
    out.push({
      assetId: row.assetId,
      mediaType: row.mediaType,
      role: row.role,
      order: row.order,
    });
  }
  return out;
}

/**
 * Strict formal Action source validation.
 * mode is required; no silent inference; no silent truncation.
 */
export function resolveOrderedImageSourceAssetIds(
  payload: Record<string, unknown>,
  maxReferenceImages: number = INPUT_IMAGES_MAX,
): {
  ok: true;
  mode: ImageGenerateMode;
  sourceAssetIds: string[];
  sourceAssets: GenerationSourceAsset[];
} | {
  ok: false;
  message: string;
} {
  const modeRaw = payload.mode;
  if (modeRaw !== "image-to-image" && modeRaw !== "text-to-image") {
    return { ok: false, message: "缺少或无效的 mode" };
  }
  const mode: ImageGenerateMode = modeRaw;

  const sourceAssetIds = asStringArray(payload.sourceAssetIds);
  const sourceAssetsRaw = parseSourceAssetsStrict(payload.sourceAssets);
  if (sourceAssetIds === null || sourceAssetsRaw === null) {
    return { ok: false, message: "sourceAssetIds 与 sourceAssets 必须同时存在且格式有效" };
  }

  const sourceAssets = [...sourceAssetsRaw].sort((a, b) => a.order - b.order);
  const orderedFromAssets = sourceAssets.map((a) => a.assetId);

  if (
    sourceAssetIds.length !== orderedFromAssets.length ||
    sourceAssetIds.some((id, i) => id !== orderedFromAssets[i])
  ) {
    return { ok: false, message: "sourceAssetIds 与 sourceAssets 不一致" };
  }

  const seenAssetIds = new Set<string>();
  const seenOrders = new Set<number>();
  for (const asset of sourceAssets) {
    if (seenAssetIds.has(asset.assetId)) {
      return { ok: false, message: "参考图 assetId 不能重复" };
    }
    if (seenOrders.has(asset.order)) {
      return { ok: false, message: "参考图 order 不能重复" };
    }
    seenAssetIds.add(asset.assetId);
    seenOrders.add(asset.order);

    if (asset.mediaType !== "image" || asset.role !== "reference_image") {
      return {
        ok: false,
        message: "图生图仅支持 image / reference_image 素材",
      };
    }
  }

  if (mode === "text-to-image") {
    if (sourceAssetIds.length > 0 || sourceAssets.length > 0) {
      return { ok: false, message: "文生图不能附带参考图" };
    }
  } else {
    if (sourceAssetIds.length < 1) {
      return { ok: false, message: "图生图至少需要一张参考图" };
    }
    const referenceLimit =
      maxReferenceImages >= 1 ? maxReferenceImages : INPUT_IMAGES_MAX;
    if (sourceAssetIds.length > referenceLimit) {
      return {
        ok: false,
        message: `最多只能上传 ${referenceLimit} 张参考图片`,
      };
    }
  }

  return { ok: true, mode, sourceAssetIds, sourceAssets };
}

function normalizeAssetFileType(fileType: unknown): string | null {
  if (typeof fileType !== "string") return null;
  const normalized = fileType.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Fetch authority URLs for image assets via current-user Asset API.
 * Never trusts Action-embedded URLs. Fail-closed on missing/unknown file_type.
 */
export async function resolveImageInputFromAssets(
  sourceAssetIds: string[],
  fetchAsset: typeof getAsset = getAsset,
): Promise<{ inputAssetIds: string[]; inputImages: string[] }> {
  const inputAssetIds: string[] = [];
  const inputImages: string[] = [];
  for (const assetId of sourceAssetIds) {
    const asset: Asset = await fetchAsset(assetId);
    if (asset.id !== assetId) {
      throw new Error(`素材身份不一致：期望 ${assetId}`);
    }
    const fileType = normalizeAssetFileType(asset.file_type);
    if (fileType !== "image") {
      throw new Error(`素材 ${assetId} 不是有效图片类型`);
    }
    if (typeof asset.oss_url !== "string" || !asset.oss_url.trim()) {
      throw new Error(`素材 ${assetId} 缺少可访问 URL`);
    }
    inputAssetIds.push(asset.id);
    inputImages.push(asset.oss_url.trim());
  }
  return { inputAssetIds, inputImages };
}

/**
 * generate_image — save a canvas image node, then submit the task on that node.
 * Persists taskId immediately for refresh-safe idempotency.
 */
export const generateImageHandler: ActionHandler = {
  type: "generate_image",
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
      // Refresh recovery: never re-call generate API — only re-report Action Result.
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
        : ctx.imageModelId;
    if (!modelId) {
      return {
        status: "failed",
        error: {
          code: "MODEL_MISSING",
          message: "缺少图片模型，无法生成",
          retryable: false,
        },
      };
    }
    const prompt = String(action.payload.prompt ?? "");
    const sources = resolveOrderedImageSourceAssetIds(
      action.payload,
      resolveImageReferenceMaxByProviderId(modelId),
    );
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
    // Text-to-image must carry a prompt; i2i may rely on source images alone.
    if (sources.mode === "text-to-image" && !prompt.trim()) {
      return {
        status: "failed",
        error: {
          code: "INVALID_PAYLOAD",
          message: "缺少 prompt",
          retryable: false,
        },
      };
    }

    // Resolve assets in the handler so Asset failures never reach generateImage.
    let resolvedInputs:
      | { inputAssetIds: string[]; inputImages: string[] }
      | undefined;
    if (sources.mode === "image-to-image") {
      try {
        const fetchAsset = ctx.fetchAsset ?? getAsset;
        resolvedInputs = await resolveImageInputFromAssets(
          sources.sourceAssetIds,
          fetchAsset,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : "参考图校验失败";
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

    const options = resolveGenerateImageOptions(action.payload);
    const generationSnapshot = {
      schemaVersion: "1.0" as const,
      mediaType: "image" as const,
      capabilityId: "generate_image" as const,
      prompt: prompt.slice(0, 8000),
      modelId,
      mode: sources.mode,
      parameters: sanitizeGenerationSnapshotParameters(options),
      sourceAssets: sources.sourceAssets,
    };

    let nodeId = existing?.nodeId ?? null;
    if (!existing?.taskId && existing?.status !== "node_created") {
      const created = await ctx.host.createGeneratingMediaNode({
        mediaType: "image",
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
      const { taskId } = await ctx.host.generateImageOnNode({
        nodeId,
        modelId,
        prompt: prompt.slice(0, 8000),
        mode: sources.mode,
        sourceAssetIds: sources.sourceAssetIds,
        sourceAssets: sources.sourceAssets,
        // Pre-resolved authority URLs (host must not re-fetch when provided).
        ...(resolvedInputs
          ? {
              resolvedInputAssetIds: resolvedInputs.inputAssetIds,
              resolvedInputImages: resolvedInputs.inputImages,
            }
          : {}),
        options,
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
            referenceImageCount: sources.sourceAssetIds.length,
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
        // Do not write unknown generation fact for determined client/business failures.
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

registerActionHandler(generateImageHandler);
