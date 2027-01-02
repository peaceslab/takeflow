import { recordVideoHint } from "@/lib/video-policy";
/**
 * 画布的文本、生图、生视频、语音都在浏览器里调度：按节点选的模型找到 TakeFlow 渠道，
 * 调 /api/generate 或对话接口，结果通过任务广播写回节点。图片、视频、音频会再存进 IndexedDB。
 */
import type {GenerationAdapter, GenerationTask,ModelDescriptor,ModelAdapter} from "@takeflow/react/core";
import { clampImageParams, IMAGE_RATIOS, specForModel, type ImageRatio } from "@/lib/image-models";
import { waitAudio, waitImage, waitVideo } from "@/lib/media-dispatch";
import {
  catalogChannels,
  catalogModelName,
  findCatalogModel,
  protocolsFor,
  modelOptions,
  parseSelection,
  resolveModelTarget,
  selectionValue,
  type ModelCapability,
  type ModelProtocol,
  type ModelTarget,
} from "@/lib/model-catalog";
import { hydrateChannelSettings, loadChannelSettings } from "@/lib/settings-store";
import {
  clampVideoParams,
  videoConstraintError,
  modesFor,
  parseVideoGenerateMode,
  pickCompatibleVideoCapabilityMode,
  specForVideoModel,
  videoModeConfigs,
} from "@/lib/video-models";
import type { ApiProviderInfo } from "@canvas/types/api";
import { loadGenerationTaskRecords, saveGenerationTaskRecord } from "./browser-flow-store";
import { readableS3Url,videoReferenceUrl } from "../api/storage-backend";
import { recordGeneration, storeGeneratedMedia, type GenerationRecord } from "./generation-history";

export type LocalTask = {
  id: string;
  type: "text" | "image" | "video" | "audio";
  prompt: string;
  status: "pending" | "processing" | "completed" | "failed";
  items?: Array<{ id: string; url: string; metadata?: Record<string, unknown> }>;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

const tasks = new Map<string, LocalTask>();
const listeners = new Set<(task: LocalTask) => void>();

/** 任务状态变化时通知画布；画布同时每 10 秒轮询一次，节点还没绑定任务 ID 时也不会漏掉结果。 */
export function onLocalTaskUpdate(listener: (task: LocalTask) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function update(id: string, patch: Partial<LocalTask>) {
  const current = tasks.get(id);
  if (!current) return;
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  tasks.set(id, next);
  listeners.forEach((listener) => listener(next));
}

/** 内存和 IndexedDB 里都没有的任务，按中断处理。图片、视频、音频会先从 IndexedDB 装回。 */
export function localTaskStatus(id: string): LocalTask {
  return (
    tasks.get(id) ?? {
      id,
      type: "image",
      prompt: "",
      status: "failed",
      error: "未收到渠道任务号，无法确认是否已扣费，请先核对渠道记录。",
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date().toISOString(),
    }
  );
}

export function listLocalTasks() {
  return [...tasks.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const label = (value: string) => ({ value, label: value });

const QWEN_VOICES = [{ value: "Cherry", label: "Cherry" }];
const GEMINI_VOICES = ["Kore", "Puck", "Zephyr", "Charon", "Leda"].map(value => ({ value, label: value }));
const SPEECH_VOICES = [
  { value: "alloy", label: "Alloy" },
  { value: "ash", label: "Ash" },
  { value: "ballad", label: "Ballad" },
  { value: "coral", label: "Coral" },
  { value: "echo", label: "Echo" },
  { value: "fable", label: "Fable" },
  { value: "nova", label: "Nova" },
  { value: "onyx", label: "Onyx" },
  { value: "sage", label: "Sage" },
  { value: "shimmer", label: "Shimmer" },
];

export async function listLocalProviders(): Promise<ApiProviderInfo[]> {
  await hydrateChannelSettings();
  const settings = loadChannelSettings();
  const images = modelOptions(settings, "image").map((option): ApiProviderInfo => {
    const spec = specForModel(option.model.id, option.channelId);
    return {
      id: option.value,
      name: option.model.name,
      description: option.channelName,
      supportedTypes: ["image"],
      supportedImageResolutions: spec.resolutions,
      supportedImageAspectRatios: IMAGE_RATIOS.map(label),
      supportedImageModes: [
        { value: "text-to-image", label: "文生图", minImages: 0, maxImages: 0 },
        ...(spec.maxReferences === 0 ? [] : [{ value: "image-to-image" as const, label: "图生图", minImages: 1, maxImages: spec.maxReferences ?? 14 }]),
      ],
      supportedImageCounts: [1, 2, 3, 4].map((value) => ({ value, label: `${value} 张` })),
      ...(spec.qualities.length
        ? {
            supportedImageQualities: spec.qualities.map(label),
            defaultImageQuality: spec.qualities[0],
          }
        : {}),
    };
  });
  const videos = modelOptions(settings, "video").map((option): ApiProviderInfo => {
    const spec = specForVideoModel(option.model.id, option.channelId, undefined, option.model.protocol);
    const soundToggle = spec.limits.sound;
    return {
      id: option.value,
      name: option.model.name,
      description: [option.channelName,spec.note].join(" · "),
      supportedTypes: ["video"],
      supportedVideoAspectRatios: spec.ratios.map(label),
      supportedVideoDurations: spec.durations.map((value) => ({ value, label: `${value} 秒` })),
      defaultVideoDuration: spec.defaultDuration,
      supportedVideoResolutions: spec.resolutions.map(label),
      defaultVideoResolution: spec.defaultResolution,
      // 模式清单、图片上限、音视频参考槽位全部由能力表下发，避免各处手写而漂移。
      supportedVideoModes: videoModeConfigs(option.model.id, option.model.protocol,option.channelId),
      ...(soundToggle ? { supportsVideoSoundToggle: true, defaultHasSound: true } : {}),
    };
  });
  const texts = [
    ...modelOptions(settings, "chat").map((option): ApiProviderInfo => ({
      id: option.value,
      name: option.model.name,
      description: option.channelName,
      supportedTypes: ["text"],
    })),
    ...settings.ollama.models
      .filter((model) => settings.ollama.enabled && model.enabled && model.id.trim())
      .map((model): ApiProviderInfo => ({
        id: selectionValue("ollama", model.id),
        name: model.name || model.id,
        description: "Ollama",
        supportedTypes: ["text"],
      })),
  ];
  const audios = await Promise.all(
    modelOptions(settings, "audio").map(async (option): Promise<ApiProviderInfo> => ({
      id: option.value,
      name: option.model.name,
      description: option.channelName,
      supportedTypes: ["audio"],
      supportedAudioModes: [{ value: "text-to-audio", label: "文字转语音" }],
      supportedVoices: await voicesFor(option),
    })),
  );
  return [...texts, ...images, ...videos, ...audios];
}

// The Seed TTS sample voice ID exceeds JavaScript's safe integer range.
const SEED_TTS_VOICE = { value: "7595874500562915867", label: "Seed 默认音色" };

const mediaVoiceCache = new Map<string, Promise<Array<{ value: string; label: string }>>>();

async function voicesFor(option: { channelId: string; model: { id: string; protocol: string; voices?: string[] } }) {
  if (option.model.protocol === "openrouter-speech") {
    return option.model.voices?.length
      ? option.model.voices.map(value => ({ value, label: value }))
      : [{ value: "", label: "模型默认音色" }];
  }
  if (option.model.protocol === "token75-audio") return [SEED_TTS_VOICE];
  if (option.model.protocol === "dashscope-speech") return QWEN_VOICES;
  if (option.model.protocol === "gemini-speech") return GEMINI_VOICES;
  if (option.model.protocol === "openai-speech") return SPEECH_VOICES;
  if (option.model.protocol !== "media-audio") return [{ value: "", label: "模型默认音色" }];
  const settings = loadChannelSettings();
  const channel = catalogChannels(settings).find((item) => item.id === option.channelId);
  if (!channel?.apiKey.trim() || !channel.baseUrl.trim()) return [{ value: "", label: "默认音色" }];
  const cacheKey = `${option.channelId}::${option.model.id}`;
  let pending = mediaVoiceCache.get(cacheKey);
  if (!pending) {
    pending = fetch("/api/generate/audio/voices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: channel.baseUrl, apiKey: channel.apiKey, model: option.model.id }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; voices?: Array<{ value?: string; label?: string }> }
          | null;
        const voices = (data?.voices || [])
          .filter((item) => item.value?.trim())
          .map((item) => ({ value: item.value!.trim(), label: item.label?.trim() || item.value!.trim() }));
        return voices.length ? voices : [{ value: "", label: "默认音色" }];
      })
      .catch(() => [{ value: "", label: "默认音色" }]);
    mediaVoiceCache.set(cacheKey, pending);
  }
  return pending;
}

function resolveTextTarget(provider: unknown) {
  const selection = typeof provider === "string" ? parseSelection(provider) : null;
  if (!selection) throw new Error("请先在节点里选择模型；模型在「设置 → 渠道」里启用");
  if (selection.channelId !== "ollama") return resolveTarget(provider, "chat");
  const settings = loadChannelSettings();
  if (!settings.ollama.enabled) throw new Error("请先启用 Ollama 渠道。");
  const model = settings.ollama.models.find((item) => item.enabled && item.id === selection.modelId);
  if (!model) throw new Error("这个 Ollama 模型已不在本机列表里，请到设置里重新拉取。");
  if (!settings.ollama.baseUrl.trim()) throw new Error("还没有填写 Ollama 地址，请先到设置里填写。");
  return {
    target: {
      channelId: "ollama",
      channelName: "Ollama",
      protocol: "openai-chat" as const,
      baseUrl: settings.ollama.baseUrl,
      apiKey: "",
    },
    model: selection.modelId,
    name: model.name || selection.modelId,
  };
}

function resolveTarget(provider: unknown, capability: ModelCapability) {
  const selection = typeof provider === "string" ? parseSelection(provider) : null;
  if (!selection) throw new Error("请先在节点里选择模型；模型在「设置 → 渠道」里启用");
  const settings = loadChannelSettings();
  const resolved = resolveModelTarget(settings, capability, selection.channelId, selection.modelId);
  if (!resolved.ok) throw new Error(resolved.error);
  return {
    target: resolved.target,
    model: selection.modelId,
    name: catalogModelName(settings, selection.channelId, selection.modelId),
  };
}

const LOCAL_URL = /^(\/|blob:)/;

/** 上游拿不到浏览器里的本地文件，提交前转成 data URL。 */
export async function portableUrl(url: string) {
  if (/^https?:/.test(url)) {
    const signed = await readableS3Url(url);
    if (signed) return signed;
  }
  if (!LOCAL_URL.test(url) && !url.startsWith(window.location.origin)) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error("参考素材读取失败");
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item)) : [];
}

const records = new Map<string, GenerationRecord>();

function requestedTaskId(value: unknown) {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return /^local-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : undefined;
}

function createTask(kind: LocalTask["type"], prompt: string, record?: GenerationRecord, requestedId?: unknown) {
  const custom = requestedTaskId(requestedId);
  const existing = custom ? tasks.get(custom) : undefined;
  if (existing) return existing;
  const now = new Date().toISOString();
  const task: LocalTask = {
    id: custom ?? `local-${crypto.randomUUID()}`,
    type: kind,
    prompt,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };
  tasks.set(task.id, task);
  if (record) records.set(task.id, record);
  return task;
}

type ResumeMeta = {
  provider: string;
  nodeId?: string;
  upstreamTaskId?: string;
  protocol?: ModelProtocol;
  endpointHash?: string;
  partialImages?: string[];
  imageCount?: number;
  inputImages?: string[];
  voice?: string;
  history?: GenerationRecord;
};

const resumeMeta = new Map<string, ResumeMeta>();
const followers = new Set<string>();

function isMediaTask(task: LocalTask | undefined): task is LocalTask & { type: "image" | "video" | "audio" } {
  return task?.type === "image" || task?.type === "video" || task?.type === "audio";
}

async function remember(taskId: string) {
  const task = tasks.get(taskId);
  if (!task) return;
  const meta = resumeMeta.get(taskId);
  if (task.type !== "text" && !meta?.provider) return;
  await saveGenerationTaskRecord(taskId, { ...task, ...(meta ?? {}) });
}

function fail(taskId: string, error?: string) {
  const selection=parseSelection(resumeMeta.get(taskId)?.provider || "");
  if(error && selection && tasks.get(taskId)?.type==="video")error=recordVideoHint(selection.channelId,selection.modelId,error);
  records.delete(taskId);
  update(taskId, { status: "failed", error });
  void remember(taskId);
}

async function finish(taskId: string, kind: GenerationRecord["kind"], urls: string[]) {
  const media = await storeGeneratedMedia(kind, urls, taskId);
  update(taskId, {
    status: "completed",
    items: media.map((item, index) => ({ id: `${taskId}-${index}`, url: item.url })),
  });
  const record = records.get(taskId);
  records.delete(taskId);
  if (record) await recordGeneration(record, media);
  await remember(taskId);
}

function optionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** 节点提交的参数里能还原回节点的那部分，跟结果一起记进生成历史。 */
function canvasRecord(body: Record<string, unknown>, prompt: string, modelName: string): GenerationRecord {
  const slashPresetId = optionalString(body.slashPresetId);
  return {
    kind: "image",
    prompt: (slashPresetId && optionalString(body.assetPromptPlain)) || prompt,
    provider: optionalString(body.provider),
    modelName,
    projectId: optionalString(body.projectId),
    nodeId: optionalString(body.nodeId),
    mode: optionalString(body.mode),
    slashPresetId,
    params: { source: "canvas", referenceCount: stringList(body.inputImages).length || undefined },
  };
}

function ok(data: unknown) {
  return Response.json({ code: 200, data, message: "" });
}

function jsonOf(body: ArrayBuffer | null): Record<string, unknown> {
  if (!body?.byteLength) return {};
  try {
    return JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type JobView = {
  ok?: boolean;
  resume?: boolean;
  status?: "processing" | "completed" | "failed";
  upstreamTaskId?: string;
  protocol?: string;
  images?: string[];
  videos?: string[];
  audio?: string;
  error?: string;
};

/** 页面重新打开时，把还没写回节点的图片、视频、音频任务装回来并继续查。 */
let hydratePromise: Promise<void> | null = null;

export function ensureGenerationTasksHydrated() {
  if (!hydratePromise) hydratePromise = hydrateGenerationTasks();
  return hydratePromise;
}

async function hydrateGenerationTasks() {
  let rows: unknown[] = [];
  try {
    rows = await loadGenerationTaskRecords();
  } catch {
    return;
  }
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const saved = row as LocalTask & ResumeMeta;
    if (!saved.id || !saved.provider || tasks.has(saved.id)) continue;
    if (saved.type !== "image" && saved.type !== "video" && saved.type !== "audio" && saved.type !== "text") continue;
    tasks.set(saved.id, {
      id: saved.id,
      type: saved.type,
      prompt: saved.prompt,
      status: saved.status,
      items: saved.items,
      error: saved.error,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    });
    resumeMeta.set(saved.id, {
      provider: saved.provider,
      nodeId: saved.nodeId || saved.history?.nodeId,
      upstreamTaskId: saved.upstreamTaskId,
      endpointHash: saved.endpointHash,
      protocol: saved.protocol,
      partialImages: saved.partialImages,
      imageCount: saved.imageCount,
      history: saved.history,
    });
    if (saved.history) records.set(saved.id, saved.history);
    if (saved.type === "text" && (saved.status === "pending" || saved.status === "processing")) {
      update(saved.id, { status: "failed", error: "文本任务在其他页面运行或已中断，请确认后手动重试" });
      continue;
    }
    if (saved.status === "pending" || saved.status === "processing") void followJob(saved.id);
  }
}

export type GenerationTaskLink = {
  id: string;
  nodeId?: string;
  status: LocalTask["status"];
  error?: string;
  items?: LocalTask["items"];
};

/** 页面重新打开后，用节点号把还没写上任务号的生成中节点对回去。 */
export async function listGenerationTaskLinks(): Promise<GenerationTaskLink[]> {
  await ensureGenerationTasksHydrated();
  return [...tasks.values()].map((task) => ({
    id: task.id,
    nodeId: resumeMeta.get(task.id)?.nodeId,
    status: task.status,
    error: task.error,
    items: task.items,
  }));
}

async function followJob(taskId: string) {
  if (followers.has(taskId)) return;
  followers.add(taskId);
  try {
    await pollJob(taskId);
  } catch (error) {
    const task = tasks.get(taskId);
    if (task && task.status !== "completed" && task.status !== "failed") {
      fail(taskId, error instanceof Error ? error.message : "生成失败");
    }
  } finally {
    followers.delete(taskId);
  }
}

// Keep the original route, never copy credentials or full URLs into the task history.
async function jobRoute(target: ModelTarget) {
  const bytes = new TextEncoder().encode(target.baseUrl.trim().replace(/\/+$/, ""));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return { protocol: target.protocol, endpointHash: Array.from(new Uint8Array(hash)).join("-") };
}

async function pollJob(taskId: string) {
  let missing = 0;
  for (let attempt = 0; attempt < 600; attempt += 1) {
    const task = tasks.get(taskId);
    if (!isMediaTask(task) || task.status === "completed" || task.status === "failed") return;
    let response: Response;
    try {
      response = await fetch(`/api/generate/jobs?id=${encodeURIComponent(taskId)}`);
    } catch {
      await sleep(2000);
      continue;
    }
    // 刷新可能赶在服务端收下任务之前。连续找不到再改走上游任务号。
    if (response.status === 404 || response.status >= 500) {
      missing += 1;
      if (missing >= 8) return resumeFromUpstream(taskId);
      await sleep(2000);
      continue;
    }
    missing = 0;
    const job = (await response.json().catch(() => null)) as JobView | null;
    const meta = resumeMeta.get(taskId);
    if (meta && job?.status === "processing" && (job.upstreamTaskId || job.images?.length)) {
      const changed = meta.upstreamTaskId !== job.upstreamTaskId || meta.partialImages?.length !== job.images?.length;
      if (changed || job.resume) {
        meta.upstreamTaskId = job.upstreamTaskId;
        meta.partialImages = job.images;
        const protocol = protocolsFor(task.type).find(item => item.id === job.protocol);
        if (protocol) meta.protocol = protocol.id;
        await remember(taskId);
      }
      if (job.resume) return resumeFromUpstream(taskId);
    }
    if (job?.status === "completed") {
      const urls = job.images?.length ? job.images : job.videos?.length ? job.videos : job.audio ? [job.audio] : [];
      if (!urls.length) return fail(taskId, "渠道没有返回结果");
      await finish(taskId, task.type, urls);
      return;
    }
    if (job?.status === "failed") return fail(taskId, job.error || "生成失败");
    await sleep(2000);
  }
  return resumeFromUpstream(taskId);
}

async function resumeFromUpstream(taskId: string) {
  const task = tasks.get(taskId);
  const meta = resumeMeta.get(taskId);
  if (!isMediaTask(task)) {
    return fail(taskId, "未收到渠道任务号，无法确认是否已扣费，请先核对渠道记录。");
  }
  try {
    await hydrateChannelSettings();
    const { target } = resolveTarget(meta?.provider, task.type);
    if (meta?.endpointHash && meta.endpointHash !== (await jobRoute(target)).endpointHash) {
      return fail(taskId, "渠道地址已更改，已停止查询。请在原渠道核对任务记录。");
    }
    if (meta?.protocol && protocolsFor(task.type).some(item => item.id === meta.protocol)) {
      target.protocol = meta.protocol;
    }
    if (task.type === "audio") {
      if (meta?.upstreamTaskId) {
        const waited = await waitAudio(target, meta.upstreamTaskId);
        if (!waited.ok || !waited.audio) return fail(taskId, waited.error);
        await finish(taskId, "audio", [waited.audio]);
        return;
      }
      return fail(taskId, "无法确认语音任务状态，请核对渠道记录后手动重试");
    }
    if (!meta?.upstreamTaskId) {
      if (task.type === "image" && meta?.partialImages?.length) return finish(taskId, "image", meta.partialImages);
      return fail(taskId, "未收到渠道任务号，无法确认是否已扣费，请先核对渠道记录。");
    }
    if (task.type === "video") {
      const waited = await waitVideo(target, meta.upstreamTaskId);
      if (!waited.ok || !waited.videos?.length) return fail(taskId, waited.error);
      await finish(taskId, "video", waited.videos);
      return;
    }
    const waited = await waitImage(target, meta.upstreamTaskId, undefined, meta.imageCount || 1);
    const images = [...(meta.partialImages ?? []), ...(waited.images ?? [])];
    if (!images.length) return fail(taskId, waited.error);
    await finish(taskId, "image", images);
  } catch (error) {
    fail(taskId, error instanceof Error ? error.message : "生成失败");
  }
}

async function acceptJob(path: string, body: Record<string, unknown>, taskId: string) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, jobId: taskId }),
  }).catch(() => null);
  // A connection loss can happen after acceptance. Follow the existing ID only.
  if (!response) return;
  const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!response.ok || !data?.ok) throw new Error(data?.error || "提交生成任务失败");
}

/** 处理画布的 generate/* 与 tasks/* 请求；其余返回 null 交给下一层。 */

const submitters = {
  text: submitLocalText,
  image: submitLocalImage,
  video: submitLocalVideo,
  audio: submitLocalAudio,
};
const inFlight = new Map<string, Promise<GenerationTask>>();
const stateMap = {
  pending: "queued",
  processing: "running",
  completed: "succeeded",
  failed: "failed",
} as const;
function taskResult(task: LocalTask): GenerationTask {
  const first = task.items?.[0];
  return {
    id: task.id,
    status: stateMap[task.status],
    text: typeof first?.metadata?.content === "string" ? first.metadata.content : undefined,
    asset: first?.url ? { id: first.id, name: task.prompt, kind: task.type } : undefined,
  };
}
export const studioModels = {
  async list() {
    return (await listLocalProviders()).map((source): ModelDescriptor & { source: ApiProviderInfo } => {
      const selection = parseSelection(source.id);
      const kind = source.supportedTypes[0] as ModelDescriptor["kind"];
      return {
        id: selection?.modelId ?? source.id,
        providerId: selection?.channelId ?? source.id,
        name: source.name,
        kind,
        source,
        capabilities: {
          [kind]: true,
          ratios: (source.supportedImageAspectRatios ?? source.supportedVideoAspectRatios)?.map(
            (x) => x.value,
          ),
          durations: source.supportedVideoDurations?.map((x) => Number(x.value)),
          tts: kind === "audio",
        },
      };
    });
  },
} satisfies ModelAdapter;
export const studioGeneration: GenerationAdapter = {
  async submit(request, signal) {
    signal.throwIfAborted();
    const taskId =
      requestedTaskId(request.idempotencyKey) ?? requestedTaskId("local-" + request.idempotencyKey);
    if (!taskId) throw new Error("无效的任务标识");
    await ensureGenerationTasksHydrated();
    signal.throwIfAborted();
    const existing = tasks.get(taskId);
    if (existing) return taskResult(existing);
    const pending = inFlight.get(taskId);
    if (pending) return pending;
    const kind = request.kind;
    if (typeof kind !== "string" || !Object.hasOwn(submitters, kind)) throw new Error("不支持的任务类型");
    const run = submitters[kind as LocalTask["type"]]({
      ...request.parameters,
      provider: selectionValue(request.providerId, request.modelId),
      projectId: request.projectId,
      nodeId: request.nodeId,
      prompt: request.prompt,
      inputImages: request.references,
      taskId,
    })
      .then(() => taskResult(localTaskStatus(taskId)))
      .finally(() => inFlight.delete(taskId));
    inFlight.set(taskId, run);
    return run;
  },
  async getTask(ref, signal) {
    await ensureGenerationTasksHydrated();
    signal.throwIfAborted();
    return taskResult(
      localTaskStatus(ref.taskId ?? requestedTaskId(ref.idempotencyKey) ?? "local-" + ref.idempotencyKey),
    );
  },
};
async function submitStudio(kind: LocalTask["type"], body: Record<string, unknown>) {
  const selection = parseSelection(String(body.provider ?? ""));
  if (!selection) throw new Error("请先在节点里选择模型；模型在「设置 → 渠道」里启用");
  const task = await studioGeneration.submit(
    {
      kind,
      idempotencyKey: requestedTaskId(body.taskId) ?? "local-" + crypto.randomUUID(),
      providerId: selection.channelId,
      modelId: selection.modelId,
      projectId: String(body.projectId ?? ""),
      nodeId: String(body.nodeId ?? ""),
      parameters: body,
      prompt: String(body.prompt ?? ""),
      references: stringList(body.inputImages),
    },
    new AbortController().signal,
  );
  return { taskId: task.id, message: "已提交" };
}
export async function handleLocalGenerateRequest(
  parts: string[],
  method: string,
  body: ArrayBuffer | null,
): Promise<Response | null> {
  const path = parts.join("/");
  try {
    if (parts[0] === "tasks") await ensureGenerationTasksHydrated();
    if (method === "GET" && path === "generate/providers")
      return ok((await studioModels.list()).map((model) => model.source));
    if (
      method === "POST" &&
      parts.length === 2 &&
      parts[0] === "generate" &&
      Object.hasOwn(submitters, parts[1])
    )
      return ok(await submitStudio(parts[1] as LocalTask["type"], jsonOf(body)));
    if (method === "POST" && path === "generate/reverse-prompt")
      return ok(await submitLocalReversePrompt(jsonOf(body)));
    if (method === "POST" && path === "generate/topaz-hd") return ok(await submitLocalHd(jsonOf(body)));
    if (method === "POST" && path === "tasks/batch-status") {
      return ok(stringList(jsonOf(body).taskIds).map(localTaskStatus));
    }
    if (method === "GET" && parts[0] === "tasks" && parts.length === 2) return ok(localTaskStatus(parts[1]));
    if (method === "GET" && path === "tasks") {
      const data = listLocalTasks();
      return ok({ data, total: data.length, page: 1, limit: data.length || 20, hasMore: false });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "生成失败";
    return Response.json({ code: 400, data: null, message, error: message }, { status: 400 });
  }
  return null;
}

function readChatContent(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .join("")
    .trim();
}

async function requestChat(target: ModelTarget, model: string, messages: Array<{ role: string; content: unknown }>) {
  const endpoint =
    target.channelId === "ollama"
      ? "/api/ollama/chat"
      : target.channelId === "manju"
        ? "/api/manju/chat"
        : "/api/openai/chat";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model,
      messages,
      stream: false,
    }),
  });
  const data = (await response.json().catch(() => null)) as { ok?: boolean; content?: unknown; error?: string } | null;
  if (!response.ok || !data?.ok) throw new Error(data?.error || "文本生成失败");
  const content = readChatContent(data.content);
  if (!content) throw new Error("模型没有返回文字");
  return content;
}

export async function submitLocalText(body: Record<string, unknown>) {
  await hydrateChannelSettings();
  const { target, model } = resolveTextTarget(body.provider);
  const prompt = String(body.prompt || "").trim();
  const images = stringList(body.inputImages);
  if (!prompt && images.length === 0) throw new Error("请先填写提示词");
  const task = createTask("text", prompt || "请描述这些图片", undefined, body.taskId);
  resumeMeta.set(task.id, {
    provider: String(body.provider || "text"),
    nodeId: optionalString(body.nodeId),
    inputImages: images,
  });
  update(task.id, { status: "processing" });
  await remember(task.id);
  void runText(task.id, target, model, prompt, images);
  return { taskId: task.id, message: "已提交" };
}

async function runText(taskId: string, target: ModelTarget, model: string, prompt: string, images: string[]) {
  update(taskId, { status: "processing" });
  try {
    const urls = await Promise.all(images.map(portableUrl));
    const content = urls.length
      ? [
          { type: "text", text: prompt || "请描述这些图片" },
          ...urls.map((url) => ({ type: "image_url", image_url: { url } })),
        ]
      : prompt;
    const text = await requestChat(target, model, [{ role: "user", content }]);
    update(taskId, {
      status: "completed",
      items: [{ id: `${taskId}-0`, url: "", metadata: { content: text } }],
    });
  } catch (error) {
    fail(taskId, error instanceof Error ? error.message : "文本生成失败");
  }
}

const REVERSE_PROMPT_INSTRUCTION = [
  "请分析这张图片，只返回一个 JSON 对象，不要其它文字或 Markdown。",
  "以下字段都必须是字符串：lensDescription、motion、compositionAngle、cameraSpecs、shotSize、narrativeAtmosphere、coreTone、emotionalTone、chinesePrompt、chineseNegativePrompt、englishPrompt、englishNegativePrompt、movieStyle、chineseTonePrompt、englishTonePrompt。",
  "tags 和 colors 必须是字符串数组。",
].join("");

function firstProviderId(capability: "chat" | "image") {
  const settings = loadChannelSettings();
  return modelOptions(settings, capability)[0]?.value ?? "";
}

async function submitLocalReversePrompt(body: Record<string, unknown>) {
  await hydrateChannelSettings();
  const imageUrl = optionalString(body.imageUrl);
  if (!imageUrl) throw new Error("当前没有可用的图片");
  const provider = optionalString(body.provider) || firstProviderId("chat");
  if (!provider) throw new Error("请先在设置里启用一个模型");
  return submitStudio("text", {
    ...body,
    provider,
    prompt: REVERSE_PROMPT_INSTRUCTION,
    inputImages: [imageUrl],
  });
}

function closestRatio(width: number, height: number) {
  if (!(width > 0 && height > 0)) return "1:1" as const;
  const target = width / height;
  let best: (typeof IMAGE_RATIOS)[number] = "1:1";
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const ratio of IMAGE_RATIOS) {
    const [w, h] = ratio.split(":").map(Number);
    const delta = Math.abs(w / h - target);
    if (delta < bestDelta) {
      best = ratio;
      bestDelta = delta;
    }
  }
  return best;
}

async function submitLocalHd(body: Record<string, unknown>) {
  await hydrateChannelSettings();
  const imageUrl = optionalString(body.imageUrl);
  if (!imageUrl) throw new Error("当前没有可用的图片");
  const provider = optionalString(body.provider) || firstProviderId("image");
  if (!provider) throw new Error("请先在设置里启用一个模型");
  const resolution = body.resolution === "4K" ? "4K" : "2K";
  const mode = optionalString(body.model) || "Standard V2";
  const width = Number(body.outputWidth);
  const height = Number(body.outputHeight);
  return submitStudio("image", {
    ...body,
    provider,
    mode: "image-to-image",
    prompt: `用图生图提升这张图片的清晰度和细节，保持原有构图、主体和风格。画面侧重：${mode}。输出高清图像。`,
    inputImages: [imageUrl],
    resolution,
    aspectRatio: closestRatio(width, height),
    imageCount: 1,
  });
}

export async function submitLocalImage(body: Record<string, unknown>) {
  await hydrateChannelSettings();
  const { target, model, name } = resolveTarget(body.provider, "image");
  const prompt = String(body.prompt || "").trim();
  if (!prompt) throw new Error("请先填写提示词");
  const ratio = IMAGE_RATIOS.includes(body.aspectRatio as ImageRatio) ? (body.aspectRatio as ImageRatio) : "1:1";
  const params = clampImageParams({
    model,
    channel: target.channelId,
    resolution: body.resolution as never,
    ratio,
    quality: body.quality as never,
    count: Number(body.imageCount) as never,
  });
  const references = await Promise.all(stringList(body.inputImages).map(portableUrl));
  const base = canvasRecord(body, prompt, name);
  const history: GenerationRecord = {
    ...base,
    kind: "image",
    aspectRatio: params.ratio,
    resolution: params.resolution,
    params: { ...base.params, count: params.count, quality: specForModel(model, target.channelId).qualities.length ? params.quality : undefined },
  };
  const task = createTask("image", prompt, history, body.taskId);
  resumeMeta.set(task.id, {
    provider: String(body.provider || ""),
    nodeId: history.nodeId,
    ...await jobRoute(target),
    imageCount: params.count,
    history,
  });
  update(task.id, { status: "processing" });
  await remember(task.id);
  void runImage(task.id, target, prompt, params, references);
  return { taskId: task.id, message: "已提交" };
}

async function runImage(
  taskId: string,
  target: ModelTarget,
  prompt: string,
  params: ReturnType<typeof clampImageParams>,
  references: string[],
) {
  try {
    await acceptJob("/api/generate/image", {
      channelId: target.channelId,
      protocol: target.protocol,
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model: params.model,
      prompt,
      resolution: params.resolution,
      ratio: params.ratio,
      quality: params.quality,
      count: params.count,
      references,
      workflow: target.workflow,
    }, taskId);
    await followJob(taskId);
  } catch (error) {
    const task = tasks.get(taskId);
    if (task?.status !== "completed" && task?.status !== "failed") {
      fail(taskId, error instanceof Error ? error.message : "生图失败");
    }
  }
}

export async function submitLocalVideo(body: Record<string, unknown>) {
  await hydrateChannelSettings();
  const { target, model, name } = resolveTarget(body.provider, "video");
  const prompt = String(body.prompt || "").trim();
  if (!prompt) throw new Error("请先填写提示词");
  const requestedMode = parseVideoGenerateMode(body.mode);
  const rawImages = stringList(body.inputImages);
  const rawVideos = stringList(body.inputVideos);
  const rawAudios = stringList(body.inputAudios);
  const counts = {
    imageCount: rawImages.length,
    videoCount: rawVideos.length,
    audioCount: rawAudios.length,
  };
  const spec=specForVideoModel(model,target.channelId,undefined,target.protocol);
  if (body.mode && !requestedMode) throw new Error("不支持的生成模式");
  const error=videoConstraintError(spec,{...counts,mode:requestedMode,resolution:body.resolution as string|undefined,duration:body.duration==null?undefined:Number(body.duration),hasSound:body.hasSound===true});
  if(error) throw new Error(error);
  const mode=requestedMode ?? pickCompatibleVideoCapabilityMode(modesFor(spec,body.resolution as string|undefined),counts);
  if(!mode) throw new Error("当前参考素材和所选生成模式不匹配");
  const prepare=async (url:string)=>/^https?:/i.test(url) ? videoReferenceUrl(url,target.protocol) : videoReferenceUrl(await portableUrl(url),target.protocol);
  const images = await Promise.all(rawImages.map(prepare));
  const videos = await Promise.all(rawVideos.map(prepare));
  const audios = await Promise.all(rawAudios.map(prepare));
  const params = clampVideoParams(
    {
      model,
      channel: target.channelId,
      resolution: body.resolution as never,
      ratio: body.aspectRatio as never,
      duration: Number(body.duration),
    },
    { hasImages: images.length > 0 },
  );
  const base = canvasRecord(body, prompt, name);
  const history: GenerationRecord = {
    ...base,
    kind: "video",
    mode,
    aspectRatio: params.ratio,
    resolution: params.resolution,
    params: {
      ...base.params,
      duration: params.duration,
      hasSound: typeof body.hasSound === "boolean" ? body.hasSound : undefined,
    },
  };
  const task = createTask("video", prompt, history, body.taskId);
  resumeMeta.set(task.id, { ...await jobRoute(target), provider: String(body.provider || ""), nodeId: history.nodeId, history });
  update(task.id, { status: "processing" });
  await remember(task.id);
  void runVideo(
    task.id,
    target,
    prompt,
    params,
    { images, videos, audios },
    mode,
    typeof body.hasSound === "boolean" ? body.hasSound : undefined,
  );
  return { taskId: task.id, message: "已提交" };
}

async function runVideo(
  taskId: string,
  target: ModelTarget,
  prompt: string,
  params: ReturnType<typeof clampVideoParams>,
  media: { images: string[]; videos: string[]; audios: string[] },
  mode: string,
  hasSound?: boolean,
) {
  try {
    await acceptJob("/api/generate/video", {
      videoLimits: target.videoLimits,
      protocol: target.protocol,
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model: params.model,
      prompt,
      resolution: params.resolution,
      ratio: params.ratio,
      duration: params.duration,
      images: media.images,
      videos: media.videos,
      audios: media.audios,
      mode,
      hasSound,
      workflow: target.workflow,
    }, taskId);
    await followJob(taskId);
  } catch (error) {
    const task = tasks.get(taskId);
    if (task?.status !== "completed" && task?.status !== "failed") {
      fail(taskId, error instanceof Error ? error.message : "视频生成失败");
    }
  }
}

export async function submitLocalAudio(body: Record<string, unknown>) {
  await hydrateChannelSettings();
  const { target, model, name } = resolveTarget(body.provider, "audio");
  if (!protocolsFor("audio").some(item => item.id === target.protocol)) {
    throw new Error("画布暂不支持该语音协议，请在设置里检查模型协议");
  }
  const prompt = String(body.prompt || "").trim();
  if (!prompt) throw new Error("请先填写要朗读的文字");
  const requestedVoice = typeof body.voice === "string" ? body.voice.trim() : "";
  const openAiVoice = SPEECH_VOICES.some((item) => item.value === requestedVoice);
  let voice = openAiVoice ? requestedVoice : SPEECH_VOICES[0].value;
  if (target.protocol === "token75-audio") {
    voice = !requestedVoice || openAiVoice ? SEED_TTS_VOICE.value : requestedVoice;
  } else if (target.protocol === "openrouter-speech") {
    const voices = findCatalogModel(loadChannelSettings(), target.channelId, model).model?.voices;
    voice = voices?.includes(requestedVoice) ? requestedVoice : voices?.[0] || "";
  } else if (target.protocol === "dashscope-speech") {
    voice = QWEN_VOICES[0].value;
  } else if (target.protocol === "gemini-speech") {
    voice = GEMINI_VOICES.some(item => item.value === requestedVoice) ? requestedVoice : "Kore";
  } else if (target.protocol !== "openai-speech") {
    voice = openAiVoice ? "" : requestedVoice;
  }
  const base = canvasRecord(body, prompt, name);
  const history: GenerationRecord = {
    ...base,
    kind: "audio",
    mode: "text-to-audio",
    params: { ...base.params, source: "canvas" },
  };
  const task = createTask("audio", prompt, history, body.taskId);
  resumeMeta.set(task.id, { ...await jobRoute(target), provider: String(body.provider || ""), nodeId: history.nodeId, voice, history });
  update(task.id, { status: "processing" });
  await remember(task.id);
  void runAudio(task.id, target, model, prompt, voice);
  return { taskId: task.id, message: "已提交" };
}

async function runAudio(taskId: string, target: ModelTarget, model: string, prompt: string, voice: string) {
  try {
    await acceptJob("/api/generate/audio", {
      protocol: target.protocol,
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model,
      input: prompt,
      voice,
    }, taskId);
    await followJob(taskId);
  } catch (error) {
    const task = tasks.get(taskId);
    if (task?.status !== "completed" && task?.status !== "failed") {
      fail(taskId, error instanceof Error ? error.message : "语音生成失败");
    }
  }
}
