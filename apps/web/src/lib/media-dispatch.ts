import { recordVideoHint } from "./video-policy";
import type { MessageAttachment } from "./attachments";
import type { ImageGenParams } from "./image-models";
import type { ModelTarget } from "./model-catalog";
import { specForVideoModel,videoConstraintError,modesFor,pickCompatibleVideoCapabilityMode,isVideoCapabilityModeCompatible, type VideoGenParams } from "./video-models";
import type { ImageTaskResult, VideoTaskResult } from "@/providers/types";

type ApiResult<T> = ({ ok: true } & T) | { ok: false; error?: string };

/** 查询接口连续报错这么多次就放弃，避免密钥失效时一直空转。 */
const MAX_QUERY_MISSES = 8;

function apiUrl(path: string, origin?: string) {
  return `${(origin || "").replace(/\/$/, "")}${path}`;
}

function abortError() {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function callApi<T>(
  path: string,
  body: Record<string, unknown>,
  origin: string | undefined,
  fallback: string,
  signal?: AbortSignal,
) {
  try {
    throwIfAborted(signal);
    const response = await fetch(apiUrl(path, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const data = (await response.json().catch(() => null)) as ApiResult<T> | null;
    return data || ({ ok: false, error: `${fallback}（${response.status}）` } as const);
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw abortError();
    return { ok: false, error: error instanceof Error ? error.message : fallback } as const;
  }
}

function targetBody(target: ModelTarget) {
  return { protocol: target.protocol, baseUrl: target.baseUrl, apiKey: target.apiKey };
}

function attachedImages(attachments: MessageAttachment[]) {
  return attachments
    .filter((item) => item.kind === "image")
    .map((item) => item.remoteUrl || item.dataUrl)
    .filter((url): url is string => Boolean(url));
}

export async function imageReferences(target: ModelTarget, attachments: MessageAttachment[] = []) {
  const images = attachedImages(attachments);
  return target.protocol === "media-image" ? images.slice(0, 14) : images;
}

export function videoImageSources(attachments: MessageAttachment[] = []) {
  return attachedImages(attachments);
}

export async function startImage(
  target: ModelTarget,
  prompt: string,
  params: ImageGenParams,
  references: string[],
  origin?: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; error?: string; taskId?: string; images?: string[] }> {
  const result = await callApi<{ images: string[]; taskIds: string[] }>(
    "/api/generate/image",
    {
      channelId: target.channelId,
      ...targetBody(target),
      model: params.model,
      prompt,
      resolution: params.resolution,
      ratio: params.ratio,
      quality: params.quality,
      count: params.count,
      references,
      workflow: target.workflow,
    },
    origin,
    "提交生图任务失败",
    signal,
  );
  if (!result.ok) return { ok: false, error: result.error || "提交生图任务失败" };
  return {
    ok: true,
    images: result.images.length ? result.images : undefined,
    taskId: result.taskIds.length ? result.taskIds.join(",") : undefined,
  };
}

export async function waitImage(
  target: ModelTarget,
  taskId: string,
  onStatus: ((status: string) => void) | undefined,
  expectedCount: number,
  origin?: string,
  signal?: AbortSignal,
) {
  const ids = taskId.split(",").map((item) => item.trim()).filter(Boolean);
  if (!ids.length) return { ok: false, error: "缺少任务 ID" };
  onStatus?.("queued");
  await sleep(5000, signal);

  const images: string[] = [];
  const pending = new Set(ids);
  const errors: string[] = [];
  const needed = Math.min(4, Math.max(1, expectedCount));
  const misses = new Map<string, number>();

  for (let i = 0; i < 180; i += 1) {
    throwIfAborted(signal);
    for (const id of [...pending]) {
      const result = await callApi<ImageTaskResult>(
        "/api/generate/image/query",
        { ...targetBody(target), taskId: id },
        origin,
        "查询生图结果失败",
        signal,
      );
      if (!result.ok) {
        if (result.error) errors.push(result.error);
        const count = (misses.get(id) || 0) + 1;
        misses.set(id, count);
        if (count >= MAX_QUERY_MISSES) pending.delete(id);
        continue;
      }
      misses.delete(id);
      if (result.status === "failed") {
        pending.delete(id);
        if (result.error) errors.push(result.error);
      } else if (result.status === "completed") {
        pending.delete(id);
        images.push(...(result.images || []));
      }
    }
    if (pending.size === 0 || images.length >= needed) break;
    onStatus?.("processing");
    await sleep(5000, signal);
  }

  if (!images.length) return { ok: false, status: "failed" as const, error: errors.at(-1) || "生图失败" };
  return { ok: true, status: "completed" as const, images };
}

export async function startVideo(
  target: ModelTarget,
  prompt: string,
  params: VideoGenParams,
  images: string[],
  origin?: string,
  signal?: AbortSignal,
  attachments:MessageAttachment[]=[],
): Promise<{ ok: boolean; error?: string; taskId?: string }> {
  const spec=specForVideoModel(params.model,target.channelId,target.videoLimits,target.protocol);
  const sources=(kind:"video"|"audio")=>attachments.filter(item=>item.kind===kind).map(item=>item.remoteUrl||item.dataUrl);
  let videos=sources("video"),audios=sources("audio");
  const counts={imageCount:images.length,videoCount:videos.length,audioCount:audios.length};
  const modes=modesFor(spec,params.resolution);
  const mode=modes.find(m=>m.value===params.mode && isVideoCapabilityModeCompatible(m,counts))?.value ?? pickCompatibleVideoCapabilityMode(modes,counts);
  const error=videoConstraintError(spec,{...counts,resolution:params.resolution,duration:params.duration,mode});
  if(error)return {ok:false,error};
  if(typeof window!=="undefined" && (images.length||videos.length||audios.length)){
    try{
      const {videoReferenceUrl}=await import("@/canvas/lib/api/storage-backend");
      const prepare=(url:string)=>videoReferenceUrl(url,target.protocol);
      images=await Promise.all(images.map(prepare));
      videos=await Promise.all(videos.map(prepare));
      audios=await Promise.all(audios.map(prepare));
    }catch(e){return {ok:false,error:e instanceof Error?e.message:"参考素材读取失败"}}
  }
  const result = await callApi<{ taskId: string }>(
    "/api/generate/video",
    {
      videoLimits:target.videoLimits,
      ...targetBody(target),
      model: params.model,
      prompt,
      resolution: params.resolution,
      ratio: params.ratio,
      duration: params.duration,
      images,videos,audios,
      mode,
      workflow: target.workflow,
    },
    origin,
    "提交视频任务失败",
    signal,
  );
  return result.ok ? { ok: true, taskId: result.taskId } : { ok: false, error: recordVideoHint(target.channelId,params.model,result.error || "提交视频任务失败") };
}

export async function waitVideo(
  target: ModelTarget,
  taskId: string,
  onStatus?: (status: string, progress?: string) => void,
  origin?: string,
  signal?: AbortSignal,
) {
  if (!taskId.trim()) return { ok: false, error: "缺少任务 ID" };
  onStatus?.("queued");
  await sleep(8000, signal);

  let error = "";
  let misses = 0;
  for (let i = 0; i < 90; i += 1) {
    throwIfAborted(signal);
    const result = await callApi<VideoTaskResult>(
      "/api/generate/video/query",
      { ...targetBody(target), taskId },
      origin,
      "查询视频结果失败",
      signal,
    );
    misses = result.ok ? 0 : misses + 1;
    if (!result.ok) {
      if (result.error) error = result.error;
      if (misses >= MAX_QUERY_MISSES) break;
    } else if (result.status === "failed") {
      return { ok: false, error: recordVideoHint(target.channelId,target.videoModelId??"",result.error || "视频生成失败") };
    } else if (result.status === "completed" && result.videos?.length) {
      return { ok: true, videos: result.videos };
    } else {
      onStatus?.(result.status, result.progress);
    }
    await sleep(8000, signal);
  }

  return { ok: false, error: error || "视频生成超时，请稍后在对话里查看" };
}

export async function waitAudio(
  target: ModelTarget,
  taskId: string,
  origin?: string,
) {
  if (!taskId.trim()) return { ok: false, error: "缺少任务 ID" };
  const interval = target.protocol === "token75-audio" ? 3000 : 2000;
  await sleep(interval);

  let error = "";
  let misses = 0;
  for (let i = 0; i < 90; i += 1) {
    const result = await callApi<{ status?: string; audio?: string; error?: string }>(
      "/api/generate/audio/query",
      { ...targetBody(target), taskId },
      origin,
      "查询语音结果失败",
    );
    misses = result.ok ? 0 : misses + 1;
    if (!result.ok) {
      if (result.error) error = result.error;
      if (misses >= MAX_QUERY_MISSES) break;
    } else if (result.status === "failed") {
      return { ok: false, error: result.error || "语音生成失败" };
    } else if (result.status === "completed" && result.audio) {
      return { ok: true, audio: result.audio };
    }
    await sleep(interval);
  }

  return { ok: false, error: error || "语音生成超时" };
}
