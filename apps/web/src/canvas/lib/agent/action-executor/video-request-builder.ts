/**
 * Pure Formal generate_video Action → generateVideo request mapper.
 * Does not invent URLs; does not truncate/reorder/downgrade modes.
 */
import {
  isVideoExtendMode,
  resolveVideoEditBillingOutputDuration,
  resolveVideoRequestSettings,
} from "@canvas/lib/videoModeBehavior";

export type VideoGenerateMode =
  | "text-to-video"
  | "image-to-video"
  | "multi-image-reference"
  | "video-to-video"
  | "video-edit"
  | "video-extend";

export type VideoSourceAsset = {
  assetId: string;
  mediaType: "image" | "video" | "audio";
  role: string;
  order: number;
};

/** Asset authority records resolved via Asset API (never Action-embedded URLs). */
export type ResolvedVideoAssetRecord = {
  id: string;
  file_type: string;
  url: string;
  duration: number | null;
};

export type AgentVideoRequestPayload = {
  mode: VideoGenerateMode;
  duration: number;
  aspectRatio: string;
  resolution: string;
  hasSound: boolean;
  inputImages?: string[];
  inputVideos?: string[];
  inputAudios?: string[];
  inputAssetIds?: string[];
  inputVideoDuration?: number;
  inputAudioDuration?: number;
  inputVideoDurations?: number[];
  inputAudioDurations?: number[];
};

/** Inclusive order range for up to MAX_SOURCE_ASSETS items: 0..19 (Agent parity). */
export const MAX_SOURCE_ASSETS = 20;
export const MAX_SOURCE_ASSET_ORDER = MAX_SOURCE_ASSETS - 1;

const VIDEO_MODES = new Set<VideoGenerateMode>([
  "text-to-video",
  "image-to-video",
  "multi-image-reference",
  "video-to-video",
  "video-edit",
  "video-extend",
]);

const ROLE_MEDIA: Record<string, "image" | "video" | "audio"> = {
  reference_image: "image",
  first_frame: "image",
  last_frame: "image",
  reference_video: "video",
  input_video: "video",
  reference_audio: "audio",
};

const IMAGE_INPUT_ROLES = new Set(["first_frame", "last_frame", "reference_image"]);
const VIDEO_INPUT_ROLES = new Set(["reference_video", "input_video"]);
const AUDIO_INPUT_ROLES = new Set(["reference_audio"]);

export function isVideoGenerateMode(value: unknown): value is VideoGenerateMode {
  return typeof value === "string" && VIDEO_MODES.has(value as VideoGenerateMode);
}

function normalizeSourceAssetsByOrder(assets: VideoSourceAsset[]): VideoSourceAsset[] {
  return [...assets].sort((a, b) => a.order - b.order);
}

/**
 * Strict formal sourceAssets parse + mode-intrinsic role matrix.
 * No silent truncation; no mode downgrade.
 */
export function resolveOrderedVideoSourceAssets(payload: Record<string, unknown>):
  | { ok: true; mode: VideoGenerateMode; sourceAssets: VideoSourceAsset[] }
  | { ok: false; message: string } {
  const modeRaw = payload.mode;
  if (!isVideoGenerateMode(modeRaw)) {
    return { ok: false, message: "缺少或无效的 mode" };
  }
  const mode = modeRaw;

  if (!Array.isArray(payload.sourceAssets)) {
    return { ok: false, message: "sourceAssets 必须存在且为数组" };
  }

  const out: VideoSourceAsset[] = [];
  const seenAssetIds = new Set<string>();
  const seenOrders = new Set<number>();
  let firstFrame = 0;
  let lastFrame = 0;

  for (const item of payload.sourceAssets) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, message: "sourceAssets 项格式无效" };
    }
    const row = item as Record<string, unknown>;
    if (typeof row.assetId !== "string" || !row.assetId) {
      return { ok: false, message: "sourceAssets.assetId 无效" };
    }
    if (row.mediaType !== "image" && row.mediaType !== "video" && row.mediaType !== "audio") {
      return { ok: false, message: "sourceAssets.mediaType 无效" };
    }
    if (typeof row.role !== "string" || !row.role) {
      return { ok: false, message: "sourceAssets.role 无效" };
    }
    if (
      typeof row.order !== "number" ||
      !Number.isInteger(row.order) ||
      row.order < 0 ||
      row.order > MAX_SOURCE_ASSET_ORDER
    ) {
      return { ok: false, message: "sourceAssets.order 无效" };
    }
    if (seenAssetIds.has(row.assetId)) {
      return { ok: false, message: "sourceAssets assetId 不能重复" };
    }
    if (seenOrders.has(row.order)) {
      return { ok: false, message: "sourceAssets order 不能重复" };
    }
    const expectedMedia = ROLE_MEDIA[row.role];
    if (!expectedMedia) {
      return { ok: false, message: `不支持的素材角色 ${row.role}` };
    }
    if (expectedMedia !== row.mediaType) {
      return {
        ok: false,
        message: `角色 ${row.role} 要求 mediaType ${expectedMedia}`,
      };
    }
    if (row.role === "first_frame") firstFrame += 1;
    if (row.role === "last_frame") lastFrame += 1;
    seenAssetIds.add(row.assetId);
    seenOrders.add(row.order);
    out.push({
      assetId: row.assetId,
      mediaType: row.mediaType,
      role: row.role,
      order: row.order,
    });
  }

  if (firstFrame > 1 || lastFrame > 1) {
    return { ok: false, message: "最多各允许一个 first_frame / last_frame" };
  }
  if (lastFrame > 0 && firstFrame === 0) {
    return { ok: false, message: "last_frame 需要配套 first_frame" };
  }

  const sourceAssets = normalizeSourceAssetsByOrder(out);
  const roleCheck = assertVideoModeSourceAssetRoles(mode, sourceAssets);
  if (!roleCheck.ok) {
    return { ok: false, message: roleCheck.message };
  }

  return { ok: true, mode, sourceAssets };
}

function assertVideoModeSourceAssetRoles(
  mode: VideoGenerateMode,
  sourceAssets: VideoSourceAsset[],
): { ok: true } | { ok: false; message: string } {
  const images = sourceAssets.filter((a) => a.mediaType === "image");
  const videos = sourceAssets.filter((a) => a.mediaType === "video");
  const audios = sourceAssets.filter((a) => a.mediaType === "audio");

  if (audios.some((a) => a.role !== "reference_audio")) {
    return { ok: false, message: "音频素材角色必须是 reference_audio" };
  }

  if (mode === "text-to-video") {
    if (sourceAssets.length > 0) {
      return { ok: false, message: "文生视频不能附带素材" };
    }
    return { ok: true };
  }

  if (mode === "image-to-video") {
    // Agent-only compat path: exactly one reference image carried as the internal
    // first_frame role. The last_frame pairing is not available in the Agent.
    if (videos.length > 0) {
      return { ok: false, message: "参考图生成视频不能附带视频素材" };
    }
    if (images.some((a) => a.role === "last_frame")) {
      return { ok: false, message: "参考图生成视频不支持尾帧素材" };
    }
    const firstFrames = images.filter((a) => a.role === "first_frame");
    if (firstFrames.length !== 1 || images.length !== 1) {
      return { ok: false, message: "当前模型不支持多张参考图，请减少为一张图片或切换模型" };
    }
    return { ok: true };
  }

  if (mode === "multi-image-reference") {
    if (images.some((a) => a.role === "first_frame" || a.role === "last_frame")) {
      return { ok: false, message: "多图参考的图片角色无效" };
    }
    if (images.some((a) => a.role !== "reference_image")) {
      return { ok: false, message: "多图参考图片角色必须是 reference_image" };
    }
    if (videos.some((a) => a.role !== "reference_video")) {
      return { ok: false, message: "多图参考视频角色无效" };
    }
    return { ok: true };
  }

  if (mode === "video-to-video") {
    if (videos.length < 1) {
      return { ok: false, message: "视频参考至少需要一个参考视频" };
    }
    if (videos.some((a) => a.role === "input_video")) {
      return { ok: false, message: "视频参考不能使用 input_video" };
    }
    if (videos.some((a) => a.role !== "reference_video")) {
      return { ok: false, message: "视频参考视频角色必须是 reference_video" };
    }
    if (images.some((a) => a.role !== "reference_image")) {
      return { ok: false, message: "视频参考图片角色必须是 reference_image" };
    }
    return { ok: true };
  }

  if (mode === "video-extend") {
    if (videos.length < 1) {
      return { ok: false, message: "视频延长至少需要一个参考视频" };
    }
    if (videos.some((a) => a.role === "input_video")) {
      return { ok: false, message: "视频延长不能使用 input_video" };
    }
    if (videos.some((a) => a.role !== "reference_video")) {
      return { ok: false, message: "视频延长视频角色必须是 reference_video" };
    }
    if (images.some((a) => a.role !== "reference_image")) {
      return { ok: false, message: "视频延长图片角色必须是 reference_image" };
    }
    return { ok: true };
  }

  if (mode === "video-edit") {
    const inputVideos = videos.filter((a) => a.role === "input_video");
    if (inputVideos.length < 1) {
      return { ok: false, message: "视频编辑至少需要一个 input_video" };
    }
    if (videos.some((a) => a.role !== "input_video")) {
      return { ok: false, message: "视频编辑仅允许 input_video" };
    }
    if (images.length > 0) {
      return { ok: false, message: "视频编辑不允许图片素材" };
    }
    if (audios.length > 0) {
      return { ok: false, message: "视频编辑不允许音频素材" };
    }
    if (sourceAssets.some((a) => a.role === "reference_video")) {
      return { ok: false, message: "视频编辑不允许 reference_video" };
    }
    if (sourceAssets.some((a) => a.role === "first_frame" || a.role === "last_frame")) {
      return { ok: false, message: "视频编辑不允许图片角色" };
    }
    return { ok: true };
  }

  return { ok: false, message: "不支持的视频模式" };
}

function requireStringParam(
  parameters: Record<string, unknown>,
  key: string,
): string | { error: string } {
  const value = parameters[key];
  if (typeof value !== "string" || !value.trim()) {
    return { error: `缺少或无效的 parameters.${key}` };
  }
  return value.trim();
}

function requireDurationSeconds(parameters: Record<string, unknown>): number | { error: string } {
  const value = parameters.durationSeconds;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return { error: "缺少或无效的 parameters.durationSeconds" };
  }
  return value;
}

function resolveHasSound(
  parameters: Record<string, unknown>,
  fallback?: boolean,
): boolean | { error: string } {
  if (typeof parameters.hasSound === "boolean") return parameters.hasSound;
  if (typeof fallback === "boolean") return fallback;
  return { error: "缺少或无效的 parameters.hasSound" };
}

/** Models without a sound switch use their catalog default. A switch keeps the card value. */
export function videoHasSoundDefault(provider: {
  supportsVideoSoundToggle?: boolean;
  defaultHasSound?: boolean;
} | null | undefined): boolean | undefined {
  if (!provider || provider.supportsVideoSoundToggle === true) return undefined;
  return provider.defaultHasSound === true;
}

function lookupResolved(
  assetId: string,
  byId: Map<string, ResolvedVideoAssetRecord>,
): ResolvedVideoAssetRecord {
  const record = byId.get(assetId);
  if (!record) {
    throw new Error(`缺少已解析素材 ${assetId}`);
  }
  if (record.id !== assetId) {
    throw new Error(`素材身份不一致：期望 ${assetId}`);
  }
  if (typeof record.url !== "string" || !record.url.trim()) {
    throw new Error(`素材 ${assetId} 缺少可访问 URL`);
  }
  return record;
}

function mapInputImages(
  sourceAssets: VideoSourceAsset[],
  byId: Map<string, ResolvedVideoAssetRecord>,
): string[] {
  const first: string[] = [];
  const last: string[] = [];
  const refs: string[] = [];
  for (const asset of sourceAssets) {
    if (!IMAGE_INPUT_ROLES.has(asset.role)) continue;
    const url = lookupResolved(asset.assetId, byId).url.trim();
    if (asset.role === "first_frame") first.push(url);
    else if (asset.role === "last_frame") last.push(url);
    else refs.push(url);
  }
  // Role-stable: first_frame before last_frame; reference_image keep source order.
  return [...first, ...last, ...refs];
}

function mapInputVideos(
  sourceAssets: VideoSourceAsset[],
  byId: Map<string, ResolvedVideoAssetRecord>,
): { urls: string[]; durations: number[] } {
  const urls: string[] = [];
  const durations: number[] = [];
  for (const asset of sourceAssets) {
    if (!VIDEO_INPUT_ROLES.has(asset.role)) continue;
    const record = lookupResolved(asset.assetId, byId);
    const duration = record.duration;
    if (!(typeof duration === "number" && Number.isFinite(duration) && duration > 0)) {
      throw new Error(`素材 ${asset.assetId} 缺少有效视频时长`);
    }
    urls.push(record.url.trim());
    durations.push(duration);
  }
  return { urls, durations };
}

function mapInputAudios(
  sourceAssets: VideoSourceAsset[],
  byId: Map<string, ResolvedVideoAssetRecord>,
): { urls: string[]; durations: number[] } {
  const urls: string[] = [];
  const durations: number[] = [];
  for (const asset of sourceAssets) {
    if (!AUDIO_INPUT_ROLES.has(asset.role)) continue;
    const record = lookupResolved(asset.assetId, byId);
    const duration = record.duration;
    if (!(typeof duration === "number" && Number.isFinite(duration) && duration > 0)) {
      throw new Error(`素材 ${asset.assetId} 缺少有效音频时长`);
    }
    urls.push(record.url.trim());
    durations.push(duration);
  }
  return { urls, durations };
}

/**
 * Map formal Action fields + Asset API records → canvas-parity generateVideo params.
 */
export function buildAgentVideoRequestPayload(input: {
  mode: VideoGenerateMode;
  parameters: Record<string, unknown>;
  sourceAssets: VideoSourceAsset[];
  resolvedAssets: ResolvedVideoAssetRecord[];
  /** Used only when parameters omit hasSound, for models without a sound switch. */
  defaultHasSound?: boolean;
}): AgentVideoRequestPayload {
  const sourceAssets = normalizeSourceAssetsByOrder(input.sourceAssets);
  const roleCheck = assertVideoModeSourceAssetRoles(input.mode, sourceAssets);
  if (!roleCheck.ok) {
    throw new Error(roleCheck.message);
  }

  if (input.resolvedAssets.length !== sourceAssets.length) {
    throw new Error("已解析素材数量与 sourceAssets 不一致");
  }

  const byId = new Map<string, ResolvedVideoAssetRecord>();
  for (const record of input.resolvedAssets) {
    if (byId.has(record.id)) {
      throw new Error(`已解析素材重复：${record.id}`);
    }
    byId.set(record.id, record);
  }
  for (const asset of sourceAssets) {
    if (!byId.has(asset.assetId)) {
      throw new Error(`缺少已解析素材 ${asset.assetId}`);
    }
  }

  const durationSeconds = requireDurationSeconds(input.parameters);
  if (typeof durationSeconds === "object") throw new Error(durationSeconds.error);
  const providedAspectRatio = input.parameters.aspectRatio;
  const aspectRatioRaw = isVideoExtendMode(input.mode)
    ? typeof providedAspectRatio === "string" && providedAspectRatio.trim()
      ? providedAspectRatio.trim()
      : "adaptive"
    : requireStringParam(input.parameters, "aspectRatio");
  if (typeof aspectRatioRaw === "object") throw new Error(aspectRatioRaw.error);
  const resolution = requireStringParam(input.parameters, "resolution");
  if (typeof resolution === "object") throw new Error(resolution.error);
  const hasSound = resolveHasSound(input.parameters, input.defaultHasSound);
  if (typeof hasSound === "object") throw new Error(hasSound.error);

  const settings = resolveVideoRequestSettings(
    input.mode,
    aspectRatioRaw,
    durationSeconds,
  );

  const inputImages = mapInputImages(sourceAssets, byId);
  const { urls: inputVideos, durations: videoDurations } = mapInputVideos(sourceAssets, byId);
  const { urls: inputAudios, durations: audioDurations } = mapInputAudios(sourceAssets, byId);
  const inputAssetIds = sourceAssets.map((a) => a.assetId);

  const payload: AgentVideoRequestPayload = {
    mode: input.mode,
    duration: settings.duration,
    aspectRatio: settings.aspectRatio,
    resolution,
    hasSound,
  };

  if (input.mode !== "text-to-video" && inputImages.length > 0) {
    payload.inputImages = inputImages;
  }
  if (inputVideos.length > 0) {
    payload.inputVideos = inputVideos;
  }
  if (inputAudios.length > 0) {
    payload.inputAudios = inputAudios;
  }
  if (inputAssetIds.length > 0) {
    payload.inputAssetIds = inputAssetIds;
  }

  const isVideoInputMode =
    input.mode === "video-to-video" ||
    input.mode === "video-edit" ||
    input.mode === "video-extend";
  if (isVideoInputMode && inputVideos.length > 0) {
    if (input.mode === "video-edit") {
      const billingDuration = resolveVideoEditBillingOutputDuration(
        input.mode,
        videoDurations[0] ?? 0,
        videoDurations,
        inputVideos.length,
      );
      if (billingDuration === undefined) {
        throw new Error("无法解析视频编辑输入时长");
      }
      payload.inputVideoDuration = billingDuration;
    } else {
      payload.inputVideoDuration = videoDurations.reduce((a, b) => a + b, 0);
    }
    // Match VideoNode: only send per-clip list when multi-clip.
    if (videoDurations.length > 1) {
      payload.inputVideoDurations = [...videoDurations];
    }
  }

  if (inputAudios.length > 0) {
    payload.inputAudioDuration = audioDurations.reduce((a, b) => a + b, 0);
    if (audioDurations.length > 1) {
      payload.inputAudioDurations = [...audioDurations];
    }
  }

  return payload;
}
