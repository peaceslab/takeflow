import { bearerHeaders, errorMessage, extractJobStatus, splitOpenAIBase } from "@/lib/upstream";
import { asRecord, textOf } from "./media-utils";
import { ProviderError, type AudioProvider } from "./types";

async function readTask(response: Response) {
  const body = asRecord(await response.json().catch(() => null));
  const task = asRecord(body?.data) ?? body;
  const requestId = response.headers.get("x-oneapi-request-id") || response.headers.get("x-request-id");
  if (!response.ok || body?.error || task?.error || extractJobStatus(body) === "failed") {
    const source = task?.error ? task : body;
    const detail = textOf(asRecord(source?.error)?.detail) || errorMessage(source, response.status);
    const suffix = requestId && !detail.includes(requestId) ? " · 请求 ID " + requestId : "";
    throw new ProviderError(`Token75 语音失败（HTTP ${response.status}）${detail}${suffix}`, response.ok ? 502 : response.status);
  }
  return task;
}

export const token75Audio: AudioProvider<"token75-audio"> = {
  id: "token75-audio",
  capability: "audio",
  async create(auth, request) {
    if (request.model !== "seed-tts-3") throw new ProviderError("该语音协议仅适用于 seed-tts-3", 400);
    if (!request.voice?.trim()) throw new ProviderError("请选择 Seed TTS 音色", 400);
    if (Array.from(request.prompt).length > 10000) throw new ProviderError("朗读文字最多 10000 字", 400);
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    const task = await readTask(await fetch(v1 + "/audio/generations", {
      method: "POST",
      headers: bearerHeaders(auth.apiKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({ model: request.model, prompt: request.prompt, voice_id: request.voice }),
    }));
    const taskId = textOf(task?.id) || textOf(task?.task_id);
    if (!taskId) throw new ProviderError("Token75 没有返回语音任务 ID");
    return { taskId };
  },
  async query(auth, taskId) {
    const { v1 } = splitOpenAIBase(auth.baseUrl);
    const response = await fetch(v1 + "/audio/generations/" + encodeURIComponent(taskId), {
      headers: bearerHeaders(auth.apiKey), cache: "no-store",
    });
    let task;
    try {
      task = await readTask(response);
    } catch (error) {
      if (error instanceof ProviderError && (response.ok || [400, 401, 403].includes(response.status))) {
        return { status: "failed", error: error.message };
      }
      throw error;
    }
    const status = extractJobStatus(task);
    const output = asRecord(task?.output) ?? asRecord(task?.result);
    const audio = textOf(output?.audio_url) || textOf(output?.url) || textOf(task?.audio_url) || textOf(task?.url);
    if (audio) return { status: "completed", audio };
    if (status === "completed") return { status: "failed", error: "Token75 语音任务已完成，但未返回音频地址" };
    return { status: status || "processing" };
  },
};
