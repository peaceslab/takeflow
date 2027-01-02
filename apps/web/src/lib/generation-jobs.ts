import { dashscopeSpeech } from "@/providers/dashscope";
import type { ImageQuality, ImageRatio, ImageResolution } from "@/lib/image-models";
import { splitOpenAIBase } from "@/lib/custom-channels";
import { digest, reserveJob, JOB_TTL, loadGenerationJob, persistGenerationJob } from "@/lib/generation-job-store";
import { explainProtocolError } from "@/lib/model-error";
import { errorMessage } from "@/lib/upstream";
import { geminiSpeech } from "@/providers/gemini";
import { findQueuedAudioProvider, findImageProvider, findVideoProvider } from "@/providers/registry";
import type { AudioProvider, ProviderAuth, VideoRequest } from "@/providers/types";

export type PublicGenerationJob = {
  id: string;
  status: "processing" | "completed" | "failed";
  upstreamTaskId?: string;
  /** 只用于恢复原任务，不能写回用户的协议选择。 */
  resume?: boolean;
  protocol?: string;
  images?: string[];
  videos?: string[];
  audio?: string;
  error?: string;
};

const jobs = ((globalThis as { __takeflowGenerationJobs?: Map<string, PublicGenerationJob> }).__takeflowGenerationJobs ??=
  new Map<string, PublicGenerationJob>());

class FatalJobError extends Error {}

const MAX_QUERY_MISSES = 8;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const writes = new Map<string, Promise<void>>();
function rememberJob(job: PublicGenerationJob) {
  jobs.set(job.id, job);
  const pending = (writes.get(job.id) ?? Promise.resolve())
    .then(() => persistGenerationJob(job))
    .catch(() => console.warn("[takeflow] 任务状态未写入磁盘"));
  writes.set(job.id, pending);
  void pending.then(() => {
    if (writes.get(job.id) === pending) writes.delete(job.id);
  });
  if (job.status !== "processing") {
    setTimeout(() => {
      if (jobs.get(job.id) === job) jobs.delete(job.id);
    }, JOB_TTL).unref();
  }
}

function patchJob(id: string, patch: Partial<PublicGenerationJob>) {
  const current = jobs.get(id);
  if (!current || current.status === "completed" || current.status === "failed") return;
  rememberJob({ ...current, ...patch });
}

export async function readGenerationJob(id: string) {
  const live = jobs.get(id);
  if (live) return live;
  const saved = await loadGenerationJob(id);
  if (!saved) return null;
  if (saved.status !== "processing") return saved;
  // A fresh process has no polling loop. Return the receipt so the browser can
  // resume with its own credentials. Never recreate a chargeable request.
  if (saved.upstreamTaskId) return { ...saved, resume: true };
  if (saved.images?.length) return { ...saved, status: "completed" as const };
  return null;
}

async function startJob(id: string, input: { protocol: string }, run: () => Promise<void>, explain?: (message: string) => string) {
  const reservation = await reserveJob(id, digest(JSON.stringify(input)));
  if (reservation === "conflict") return false;
  if (reservation === "existing") return true;
  rememberJob({ id, status: "processing", protocol: input.protocol });
  void run().catch((error) => {
    const raw = error instanceof Error ? error.message : "生成失败";
    patchJob(id, { status: "failed", error: explain ? explain(raw) : raw });
  });
  return true;
}

export type ImageJobInput = {
  channelId?: string;
  protocol: string;
  auth: ProviderAuth;
  model: string;
  prompt: string;
  resolution: ImageResolution;
  ratio: ImageRatio;
  quality: ImageQuality;
  count: number;
  references: string[];
  /** ComfyUI 这类本机协议要带的工作流 JSON。 */
  workflow?: string;
};

/** 用一个协议出图。同步协议直接给图，异步协议给任务号。 */
type ImageCheckpoint = (images: string[], taskIds: string[]) => void;
async function generateImageOnce(protocol: string, input: ImageJobInput, checkpoint?: ImageCheckpoint) {
  const provider = findImageProvider(protocol);
  if (!provider) throw new Error(`不支持的生图协议：${protocol}`);
  const request = {
    channelId: input.channelId,
    model: input.model,
    prompt: input.prompt,
    resolution: input.resolution,
    ratio: input.ratio,
    quality: input.quality,
    references: input.references,
    workflow: input.workflow,
  };
  const count = Math.min(4, Math.max(1, Math.round(input.count) || 1));
  const received: Array<{ images: string[]; taskId?: string }> = [];
  const settled = await Promise.allSettled(Array.from({ length: count }, async (_, index) => {
    const result = await provider.generate(input.auth, request);
    received[index] = result;
    checkpoint?.(received.flatMap(item => item.images), received.flatMap(item => item.taskId ? [item.taskId] : []));
    return result;
  }));
  const images: string[] = [];
  const taskIds: string[] = [];
  for (const job of settled) {
    if (job.status !== "fulfilled") continue;
    images.push(...job.value.images);
    if (job.value.taskId) taskIds.push(job.value.taskId);
  }
  if (!images.length && !taskIds.length) {
    const failed = settled.find((job) => job.status === "rejected");
    throw failed?.status === "rejected" && failed.reason instanceof Error ? failed.reason : new Error("生图请求失败");
  }
  return { images, taskIds };
}

/** 每张图只向选定协议提交一次，避免上游已接单后跨接口重复计费。 */
export async function executeImageGeneration(input: ImageJobInput) {
  return { ...await generateImageOnce(input.protocol, input), protocol: input.protocol };
}

async function pollImageTasks(input: ImageJobInput, taskIds: string[], images: string[], checkpoint: ImageCheckpoint) {
  const provider = findImageProvider(input.protocol);
  if (!provider?.query) throw new Error("这个生图协议不能查询任务");
  const pending = new Set(taskIds);
  const misses = new Map<string, number>();
  const errors: string[] = [];
  const needed = Math.min(4, Math.max(1, input.count));
  await sleep(5000);
  for (let attempt = 0; attempt < 180 && pending.size && images.length < needed; attempt += 1) {
    for (const taskId of [...pending]) {
      try {
        const result = await provider.query(input.auth, taskId);
        misses.delete(taskId);
        if (result.status === "failed") {
          pending.delete(taskId);
          if (result.error) errors.push(result.error);
        } else if (result.status === "completed") {
          pending.delete(taskId);
          images.push(...(result.images || []));
          checkpoint([...images], [...pending]);
        }
      } catch (error) {
        const count = (misses.get(taskId) || 0) + 1;
        misses.set(taskId, count);
        if (error instanceof Error) errors.push(error.message);
        if (count >= MAX_QUERY_MISSES) pending.delete(taskId);
      }
    }
    if (pending.size === 0 || images.length >= needed) break;
    await sleep(5000);
  }
  if (!images.length) throw new Error(errors.at(-1) || "生图失败");
  return images;
}

/** 先返回，生成在服务进程里继续。页面关掉后，再用任务号来取。 */
export function acceptImageJob(id: string, input: ImageJobInput) {
  return startJob(id, input, async () => {
    const checkpoint: ImageCheckpoint = (images, tasks) => patchJob(id, {
      images, upstreamTaskId: tasks.join(",") || undefined,
    });
    const started = await generateImageOnce(input.protocol, input, checkpoint);
    await writes.get(id);
    const images = started.taskIds.length
      ? await pollImageTasks(input, started.taskIds, [...started.images], checkpoint)
      : started.images;
    patchJob(id, { status: "completed", images });
  }, (message) => explainProtocolError(message, input.protocol, input.model, input.channelId));
}

export function acceptVideoJob(id: string, input: { protocol: string; auth: ProviderAuth; request: VideoRequest }) {
  return startJob(id, input, async () => {
    // Creation may be billable even if the response is lost. Only poll an acknowledged task.
    const provider = findVideoProvider(input.protocol);
    if (!provider) throw new Error(`不支持的视频协议：${input.protocol}`);
    const created = await provider.create(input.auth, input.request);
    patchJob(id, { upstreamTaskId: created.taskId });
    await writes.get(id);
    await sleep(8000);
    let error = "";
    let misses = 0;
    for (let attempt = 0; attempt < 90; attempt += 1) {
      try {
        const result = await provider.query(input.auth, created.taskId);
        misses = 0;
        if (result.status === "failed") throw new FatalJobError(result.error || "视频生成失败");
        if (result.status === "completed" && result.videos?.length) {
          patchJob(id, { status: "completed", videos: result.videos });
          return;
        }
      } catch (caught) {
        if (caught instanceof FatalJobError) throw caught;
        misses += 1;
        error = caught instanceof Error ? caught.message : "查询视频结果失败";
        if (misses >= MAX_QUERY_MISSES) throw new Error(error);
      }
      await sleep(8000);
    }
    throw new Error(error || "视频生成超时");
  }, (message) => explainProtocolError(message, input.protocol, input.request.model));
}

export type AudioJobInput = {
  protocol: string;
  auth: ProviderAuth;
  model: string;
  text: string;
  voice: string;
};

export async function synthesizeSpeech(input: { auth: ProviderAuth; model: string; text: string; voice: string }) {
  const v1 = splitOpenAIBase(input.auth.baseUrl).v1;
  const response = await fetch(`${v1}/audio/speech`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.auth.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: input.model,
      input: input.text,
      voice: input.voice || undefined,
      response_format: "mp3",
    }),
  });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!response.ok || (type && !type.startsWith("audio/") && type !== "application/octet-stream")) {
    const data = await response.json().catch(() => null);
    throw new Error(data || !response.ok ? errorMessage(data, response.status) : "渠道返回的内容不是音频");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.byteLength) throw new Error("渠道没有返回音频");
  const mime = type?.startsWith("audio/") ? type : "audio/mpeg";
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

async function synthesizeQueuedSpeech(
  provider: AudioProvider,
  input: AudioJobInput,
  onTaskId?: (taskId: string) => void,
) {
  const created = await provider.create(input.auth, {
    model: input.model,
    prompt: input.text,
    voice: input.voice,
  });
  onTaskId?.(created.taskId);
  const interval = provider.id === "token75-audio" ? 3000 : 2000;
  await sleep(interval);
  let error = "";
  let misses = 0;
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const result = await provider.query(input.auth, created.taskId);
      misses = 0;
      if (result.status === "failed") throw new FatalJobError(result.error || "语音生成失败");
      if (result.status === "completed" && result.audio) return result.audio;
    } catch (caught) {
      if (caught instanceof FatalJobError) throw caught;
      misses += 1;
      error = caught instanceof Error ? caught.message : "查询语音结果失败";
      if (misses >= MAX_QUERY_MISSES) throw new Error(error);
    }
    await sleep(interval);
  }
  throw new Error(error || "语音生成超时");
}

export async function executeAudioGeneration(input: AudioJobInput, onTaskId?: (taskId: string) => void) {
  if (input.protocol === "openrouter-speech") return synthesizeSpeech(input);
  if (input.protocol === "dashscope-speech") return dashscopeSpeech(input);
  if (input.protocol === "gemini-speech") return geminiSpeech(input);
  const queued = findQueuedAudioProvider(input.protocol);
  if (queued) return synthesizeQueuedSpeech(queued, input, onTaskId);
  if (input.protocol && input.protocol !== "openai-speech") {
    throw new Error(`不支持的语音协议：${input.protocol}`);
  }
  return synthesizeSpeech(input);
}

export function acceptAudioJob(id: string, input: AudioJobInput) {
  return startJob(id, input, async () => {
    const audio = await executeAudioGeneration(input, (taskId) => patchJob(id, { upstreamTaskId: taskId }));
    patchJob(id, { status: "completed", audio });
  }, (message) => explainProtocolError(message, input.protocol, input.model));
}
