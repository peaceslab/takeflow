/**
 * ComfyUI 本机协议的实现。用户把自己在 ComfyUI 里导出的 API 格式工作流贴到信道面板，
 * 出图时提交 POST /prompt，再靠 GET /history/{prompt_id} 轮询、GET /view 取回文件。
 */
import { fillComfyWorkflow, parseComfyWorkflow, splitComfyuiBase } from "@/lib/comfyui";
import {
  ProviderError,
  type ImageProvider,
  type ImageTaskResult,
  type VideoProvider,
  type VideoTaskResult,
} from "./types";

type ComfyMediaRef = { filename: string; subfolder?: string; type?: string };

type ComfyHistoryEntry = {
  status?: { status_str?: string; messages?: unknown[] };
  outputs?: Record<string, unknown>;
};

function comfyErrorMessage(data: unknown, status: number) {
  const record = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const error = record.error as Record<string, unknown> | undefined;
  if (error && typeof error.message === "string") {
    const details = typeof error.details === "string" && error.details ? `（${error.details}）` : "";
    return `ComfyUI 拒绝了工作流：${error.message}${details}`;
  }
  const nodeErrors = record.node_errors as Record<string, unknown> | undefined;
  if (nodeErrors) {
    for (const value of Object.values(nodeErrors)) {
      const errors = (value as { errors?: Array<{ message?: unknown }> } | null)?.errors;
      const message = errors?.find((item) => typeof item?.message === "string")?.message;
      if (typeof message === "string") return `ComfyUI 节点报错：${message}`;
    }
  }
  return `ComfyUI 返回 ${status}`;
}

async function submitWorkflow(origin: string, workflow: string, prompt: string) {
  const parsed = parseComfyWorkflow(fillComfyWorkflow(workflow, { prompt }));
  if (!parsed.ok) throw new ProviderError(`这个模型的工作流不可用：${parsed.error}`);
  let response: Response;
  try {
    response = await fetch(`${origin}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: parsed.graph, client_id: crypto.randomUUID() }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ProviderError("无法连接本机 ComfyUI，请确认已启动且地址正确");
  }
  const data = await response.json().catch(() => null);
  const promptId = (data as { prompt_id?: unknown } | null)?.prompt_id;
  if (!response.ok || typeof promptId !== "string" || !promptId) {
    throw new ProviderError(comfyErrorMessage(data, response.status), response.ok ? 502 : response.status);
  }
  return promptId;
}

async function readHistory(origin: string, promptId: string) {
  let response: Response;
  try {
    response = await fetch(`${origin}/history/${encodeURIComponent(promptId)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ProviderError("查询 ComfyUI 结果失败，请确认服务还在运行");
  }
  if (!response.ok) throw new ProviderError(`ComfyUI 返回 ${response.status}`, response.status);
  const data = await response.json().catch(() => null);
  return (data as Record<string, ComfyHistoryEntry> | null)?.[promptId];
}

function readRefs(value: unknown): ComfyMediaRef[] {
  if (!Array.isArray(value)) return [];
  const refs: ComfyMediaRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.filename !== "string" || !record.filename) continue;
    refs.push({
      filename: record.filename,
      subfolder: typeof record.subfolder === "string" ? record.subfolder : undefined,
      type: typeof record.type === "string" ? record.type : undefined,
    });
  }
  return refs;
}

/** SaveImage 出图片，VHS / SaveVideo 这类节点出 gifs、videos。 */
function collectOutputs(entry: ComfyHistoryEntry | undefined) {
  const images: ComfyMediaRef[] = [];
  const videos: ComfyMediaRef[] = [];
  for (const output of Object.values(entry?.outputs || {})) {
    if (!output || typeof output !== "object") continue;
    const record = output as Record<string, unknown>;
    images.push(...readRefs(record.images));
    videos.push(...readRefs(record.videos), ...readRefs(record.gifs));
  }
  return { images, videos };
}

function executionError(entry: ComfyHistoryEntry | undefined) {
  const messages = entry?.status?.messages;
  if (Array.isArray(messages)) {
    for (const message of messages) {
      if (!Array.isArray(message) || message[0] !== "execution_error") continue;
      const payload = message[1] as { exception_message?: unknown; node_type?: unknown } | undefined;
      if (typeof payload?.exception_message === "string") {
        const node = typeof payload.node_type === "string" ? `（${payload.node_type}）` : "";
        return `ComfyUI 执行出错${node}：${payload.exception_message}`;
      }
    }
  }
  return "ComfyUI 工作流执行失败";
}

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

function mimeFor(filename: string) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

async function fetchMedia(origin: string, ref: ComfyMediaRef) {
  const params = new URLSearchParams({ filename: ref.filename, type: ref.type || "output" });
  if (ref.subfolder) params.set("subfolder", ref.subfolder);
  let response: Response;
  try {
    response = await fetch(`${origin}/view?${params.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new ProviderError("读取 ComfyUI 生成结果失败");
  }
  if (!response.ok) throw new ProviderError(`读取 ComfyUI 生成结果失败（${response.status}）`);
  const header = (response.headers.get("content-type") || "").split(";")[0].trim();
  const mime = header && header !== "application/octet-stream" ? header : mimeFor(ref.filename);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.byteLength) throw new ProviderError("ComfyUI 生成结果是空文件");
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

function workflowOf(workflow?: string) {
  const value = workflow?.trim();
  if (!value) throw new ProviderError("这个 ComfyUI 模型还没有贴工作流 JSON，请到设置里补齐。");
  return value;
}

export const comfyuiImage: ImageProvider<"comfyui-image"> = {
  id: "comfyui-image",
  capability: "image",

  async generate(auth, request) {
    const { origin } = splitComfyuiBase(auth.baseUrl);
    const taskId = await submitWorkflow(origin, workflowOf(request.workflow), request.prompt);
    return { images: [], taskId };
  },

  async query(auth, taskId): Promise<ImageTaskResult> {
    const { origin } = splitComfyuiBase(auth.baseUrl);
    const entry = await readHistory(origin, taskId);
    if (!entry) return { status: "processing" };
    if (entry.status?.status_str === "error") return { status: "failed", error: executionError(entry) };
    const { images } = collectOutputs(entry);
    if (!images.length) {
      return entry.status?.status_str === "success"
        ? { status: "failed", error: "工作流跑完了但没有图片输出，请在 ComfyUI 里加一个 SaveImage 节点。" }
        : { status: "processing" };
    }
    return { status: "completed", images: await Promise.all(images.map((ref) => fetchMedia(origin, ref))) };
  },
};

export const comfyuiVideo: VideoProvider<"comfyui-video"> = {
  id: "comfyui-video",
  capability: "video",

  async create(auth, request) {
    const { origin } = splitComfyuiBase(auth.baseUrl);
    return { taskId: await submitWorkflow(origin, workflowOf(request.workflow), request.prompt) };
  },

  async query(auth, taskId): Promise<VideoTaskResult> {
    const { origin } = splitComfyuiBase(auth.baseUrl);
    const entry = await readHistory(origin, taskId);
    if (!entry) return { status: "processing" };
    if (entry.status?.status_str === "error") return { status: "failed", error: executionError(entry) };
    const { images, videos } = collectOutputs(entry);
    const refs = videos.length ? videos : images;
    if (!refs.length) {
      return entry.status?.status_str === "success"
        ? { status: "failed", error: "工作流跑完了但没有视频输出，请在 ComfyUI 里加一个保存视频的节点。" }
        : { status: "processing" };
    }
    return { status: "completed", videos: await Promise.all(refs.map((ref) => fetchMedia(origin, ref))) };
  },
};
