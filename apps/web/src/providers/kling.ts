import { createHmac } from "node:crypto";
import { errorMessage, normalizeJobStatus } from "@/lib/upstream";
import { asList, asRecord, readMedia, textOf, trimBase } from "./media-utils";
import { ProviderError, type ImageProvider, type ProviderAuth, type VideoProvider } from "./types";

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** 旧版 AccessKey + SecretKey 需要签 HS256 JWT，有效期 30 分钟。 */
function signJwt(accessKey: string, secretKey: string) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iss: accessKey, exp: now + 1800, nbf: now - 5 }));
  const signature = base64url(createHmac("sha256", secretKey).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${signature}`;
}

/** API Key 直接作为 Bearer；填成「AccessKey:SecretKey」时改用 JWT。 */
function klingHeaders(apiKey: string): HeadersInit {
  const [accessKey, secretKey] = apiKey.split(":").map((item) => item.trim());
  const token = accessKey && secretKey ? signJwt(accessKey, secretKey) : apiKey.trim();
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

function klingRoot(baseUrl: string) {
  return trimBase(baseUrl, /\/v1$/);
}

async function call(auth: ProviderAuth, path: string, payload?: Record<string, unknown>) {
  const response = await fetch(`${klingRoot(auth.baseUrl)}${path}`, {
    method: payload ? "POST" : "GET",
    headers: klingHeaders(auth.apiKey),
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });
  const data = asRecord(await response.json().catch(() => null));
  if (!response.ok || data?.code !== 0 || data.data == null) {
    const status = response.ok ? 502 : response.status;
    throw new ProviderError(textOf(data?.message) || errorMessage(data, response.status), status);
  }
  return asRecord(data.data) ?? {};
}

/** 可灵的图片字段收裸 base64，不能带 data: 前缀。 */
async function imageField(source: string) {
  return /^https?:\/\//i.test(source) ? source : (await readMedia(source)).base64;
}

function taskState(record: Record<string, unknown>) {
  return {
    status: normalizeJobStatus(record.task_status) || "queued",
    error: textOf(record.task_status_msg),
    result: asRecord(record.task_result),
  };
}

const urlsOf = (list: unknown) => asList(list).map((item) => textOf(asRecord(item)?.url)).filter(Boolean);

/** 预设里图片模型带 -image 后缀，用来和同名视频模型区分，提交时去掉。 */
const imageModelName = (model: string) => model.replace(/-image$/i, "");

/** 可灵官方生图：POST /v1/images/generations 后按 ID 查询。 */
export const klingImage: ImageProvider<"kling-image"> = {
  id: "kling-image",
  capability: "image",

  async generate(auth, request) {
    const [reference] = request.references;
    const record = await call(auth, "/v1/images/generations", {
      model_name: imageModelName(request.model),
      prompt: request.prompt,
      n: 1,
      aspect_ratio: request.ratio,
      resolution: request.resolution === "1K" ? "1k" : "2k",
      ...(reference ? { image: await imageField(reference) } : {}),
    });
    const taskId = textOf(record.task_id);
    if (!taskId) throw new ProviderError("渠道没有返回任务 ID");
    return { images: [], taskId };
  },

  async query(auth, taskId) {
    const state = taskState(await call(auth, `/v1/images/generations/${encodeURIComponent(taskId)}`));
    const images = urlsOf(state.result?.images);
    if (state.status === "failed" || (state.status === "completed" && !images.length)) {
      return { status: "failed", error: state.error || "生图失败" };
    }
    if (state.status === "completed") return { status: "completed", images };
    return { status: state.status };
  },
};

/** 720p 走标准模式，1080p 走专家模式，4K 只有 v3 支持。 */
function klingMode(resolution: string) {
  const value = resolution.toLowerCase();
  if (value === "4k") return "4k";
  return value === "1080p" ? "pro" : "std";
}

/** 可灵官方视频：文生 / 图生是两个接口，任务 ID 记成「接口/ID」以便查询。 */
export const klingVideo: VideoProvider<"kling-video"> = {
  id: "kling-video",
  capability: "video",

  async create(auth, request) {
    const useImages = request.mode !== "text-to-video";
    const [first, last] = useImages ? request.images : [];
    const operation = first ? "image2video" : "text2video";
    const record = await call(auth, `/v1/videos/${operation}`, {
      model_name: request.model,
      prompt: request.prompt,
      duration: String(request.duration),
      mode: klingMode(request.resolution),
      ...(first
        ? { image: await imageField(first), ...(last ? { image_tail: await imageField(last) } : {}) }
        : { aspect_ratio: request.ratio }),
    });
    const taskId = textOf(record.task_id);
    if (!taskId) throw new ProviderError("渠道没有返回任务 ID");
    return { taskId: `${operation}/${taskId}` };
  },

  async query(auth, taskId) {
    const [operation, id] = taskId.includes("/") ? taskId.split("/") : ["text2video", taskId];
    const state = taskState(await call(auth, `/v1/videos/${operation}/${encodeURIComponent(id)}`));
    const [url] = urlsOf(state.result?.videos);
    if (state.status === "failed" || (state.status === "completed" && !url)) {
      return { status: "failed", error: state.error || "视频生成失败" };
    }
    if (state.status === "completed") return { status: "completed", videos: [url] };
    return { status: state.status };
  },
};

/** 设置页测试连接：查一页文生视频任务列表，只验证鉴权。 */
export async function testKling(auth: ProviderAuth) {
  await call(auth, "/v1/videos/text2video?pageNum=1&pageSize=1");
}
