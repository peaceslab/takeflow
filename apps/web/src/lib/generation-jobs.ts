import type { ImageQuality, ImageRatio, ImageResolution } from "@/lib/image-models";
import { splitOpenAIBase } from "@/lib/custom-channels";
import { digest, reserveJob, JOB_TTL, loadGenerationJob, persistGenerationJob } from "@/lib/generation-job-store";
import { explainProtocolError, isProtocolMismatch } from "@/lib/model-error";
import { errorMessage } from "@/lib/upstream";
import { falAudio } from "@/providers/fal";
import { mediaAudio } from "@/providers/media";
import { protocolAttempts } from "@/providers/protocols";
import { replicateAudio } from "@/providers/replicate";
import { findImageProvider, findVideoProvider } from "@/providers/registry";
import type { AudioProvider, ProviderAuth, VideoRequest } from "@/providers/types";

export type PublicGenerationJob = {
  id: string;
  status: "processing" | "completed" | "failed";
  upstreamTaskId?: string;
  /** 实际提交成功的协议；协议自动降级后才会带上，用于写回模型记忆。 */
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
  if (saved.status === "completed" || saved.status === "failed") {
    return saved;
  }
  return null;
}

async function startJob(id: string, input: unknown, run: () => Promise<void>, explain?: (message: string) => string) {
  const reservation = await reserveJob(id, digest(JSON.stringify(input)));
  if (reservation === "conflict") return false;
  if (reservation === "existing") return true;
  rememberJob({ id, status: "processing" });
  void run().catch((error) => {
    const raw = error instanceof Error ? error.message : "生成失败";
    patchJob(id, { status: "failed", error: explain ? explain(raw) : raw });
  });
  return true;
}

export type ImageJobInput = {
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
async function generateImageOnce(protocol: string, input: ImageJobInput) {
  const provider = findImageProvider(protocol);
  if (!provider) throw new Error(`不支持的生图协议：${protocol}`);
  const request = {
    model: input.model,
    prompt: input.prompt,
    resolution: input.resolution,
    ratio: input.ratio,
    quality: input.quality,
    references: input.references,
    workflow: input.workflow,
  };
  const count = Math.min(4, Math.max(1, Math.round(input.count) || 1));
  const settled = await Promise.allSettled(Array.from({ length: count }, () => provider.generate(input.auth, request)));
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

/** 主协议报「协议不对」时，按同族备选依次改试；别的错误直接抛出。返回真正用上的协议。 */
export async function executeImageGeneration(input: ImageJobInput) {
  const attempts = protocolAttempts(input.protocol);
  for (let index = 0; index < attempts.length; index += 1) {
    const protocol = attempts[index];
    try {
      const result = await generateImageOnce(protocol, input);
      return { ...result, protocol };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (index === attempts.length - 1 || !isProtocolMismatch(message)) throw error;
    }
  }
  throw new Error("生图请求失败");
}

async function pollImageTasks(input: ImageJobInput, taskIds: string[], images: string[]) {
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
    const started = await executeImageGeneration(input);
    if (started.protocol !== input.protocol) patchJob(id, { protocol: started.protocol });
    if (!started.taskIds.length) {
      patchJob(id, { status: "completed", images: started.images });
      return;
    }
    patchJob(id, { upstreamTaskId: started.taskIds.join(",") });
    const images = await pollImageTasks({ ...input, protocol: started.protocol }, started.taskIds, [
      ...started.images,
    ]);
    patchJob(id, { status: "completed", images });
  }, (message) => explainProtocolError(message, input.protocol, input.model));
}

export function acceptVideoJob(id: string, input: { protocol: string; auth: ProviderAuth; request: VideoRequest }) {
  return startJob(id, input, async () => {
    const attempts = protocolAttempts(input.protocol);
    let created: { taskId: string } | null = null;
    let provider = findVideoProvider(input.protocol);
    for (let index = 0; index < attempts.length; index += 1) {
      const found = findVideoProvider(attempts[index]);
      if (!found) throw new Error(`不支持的视频协议：${attempts[index]}`);
      try {
        created = await found.create(input.auth, input.request);
        provider = found;
        if (attempts[index] !== input.protocol) patchJob(id, { protocol: attempts[index] });
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (index === attempts.length - 1 || !isProtocolMismatch(message)) throw error;
      }
    }
    if (!created || !provider) throw new Error("视频生成失败");
    patchJob(id, { upstreamTaskId: created.taskId });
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
      voice: input.voice,
      response_format: "mp3",
    }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(errorMessage(data, response.status));
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.byteLength) throw new Error("渠道没有返回音频");
  const mime = (response.headers.get("content-type") || "audio/mpeg").split(";")[0] || "audio/mpeg";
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
  await sleep(2000);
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
    await sleep(2000);
  }
  throw new Error(error || "语音生成超时");
}

const QUEUED_AUDIO_PROVIDERS: Record<string, AudioProvider> = {
  "media-audio": mediaAudio,
  "fal-audio": falAudio,
  "replicate-audio": replicateAudio,
};

export async function executeAudioGeneration(input: AudioJobInput, onTaskId?: (taskId: string) => void) {
  const queued = QUEUED_AUDIO_PROVIDERS[input.protocol];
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
