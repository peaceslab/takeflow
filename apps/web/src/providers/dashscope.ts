import { sizeFromRatio } from "@/lib/image-models";
import { bearerHeaders, errorMessage, normalizeJobStatus } from "@/lib/upstream";
import { asList, asRecord, textOf, trimBase } from "./media-utils";
import { ProviderError, type ImageProvider, type ImageRequest, type ProviderAuth, type VideoProvider } from "./types";

/** 兼容填成 OpenAI 兼容地址的情况，统一落到原生 /api/v1。 */
export function dashscopeRoot(baseUrl: string) {
  const trimmed = trimBase(baseUrl, /\/compatible-mode\/v1$/);
  return /\/api\/v1$/.test(trimmed) ? trimmed : `${trimmed}/api/v1`;
}

const asyncHeaders = (apiKey: string) =>
  bearerHeaders(apiKey, { "Content-Type": "application/json", "X-DashScope-Async": "enable" });

async function submit(auth: ProviderAuth, path: string, payload: Record<string, unknown>) {
  const response = await fetch(`${dashscopeRoot(auth.baseUrl)}${path}`, {
    method: "POST",
    headers: asyncHeaders(auth.apiKey),
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  const taskId = textOf(asRecord(asRecord(data)?.output)?.task_id);
  if (data?.code || data?.error || normalizeJobStatus(data?.output?.task_status) === "failed") {
    throw new ProviderError(errorMessage(data?.output?.message ? data.output : data, 502), response.ok ? 502 : response.status);
  }
  if (!response.ok || !taskId) {
    throw new ProviderError(
      response.ok ? "渠道没有返回任务 ID" : errorMessage(data, response.status),
      response.ok ? 502 : response.status,
    );
  }
  return taskId;
}

async function task(auth: ProviderAuth, taskId: string) {
  const response = await fetch(`${dashscopeRoot(auth.baseUrl)}/tasks/${encodeURIComponent(taskId)}`, {
    headers: bearerHeaders(auth.apiKey),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  const output = asRecord(asRecord(data)?.output);
  if (!response.ok || !output) {
    throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
  }
  return {
    status: normalizeJobStatus(output.task_status) || "queued",
    output,
    error: textOf(output.message) || textOf(output.code),
  };
}

/** 万相 2.6 起生图走 image-generation（messages 输入），更早的走 text2image。 */
function usesMessageProtocol(model: string) {
  return /wan2\.[6-9]|wan[3-9]/i.test(model);
}

/** 新协议要求总像素在 1280² 到 1440² 之间，旧协议每边 512–1440。 */
function imageSize(model: string, ratio: string) {
  const [w, h] = ratio.split(":").map(Number);
  const r = w && h ? w / h : 1;
  const area = /wan2\.[5-9]|wan[3-9]/i.test(model) ? 1280 * 1280 : 1024 * 1024;
  let width = Math.sqrt(area * r);
  let height = Math.sqrt(area / r);
  if (!usesMessageProtocol(model)) {
    const scale = Math.min(1, 1440 / Math.max(width, height));
    width *= scale;
    height *= scale;
  }
  const snap = (value: number) => Math.round(value / 16) * 16;
  return `${snap(width)}*${snap(height)}`;
}

function imageUrls(output: Record<string, unknown>) {
  const urls = asList(output.results).map((item) => textOf(asRecord(item)?.url));
  for (const choice of asList(output.choices)) {
    for (const part of asList(asRecord(asRecord(choice)?.message)?.content)) {
      urls.push(textOf(asRecord(part)?.image));
    }
  }
  return urls.filter(Boolean);
}

/** Qwen 多模态接口直接返回图片。参考图顺序对应提示词中的图号。 */
async function qwenImage(auth: ProviderAuth, request: ImageRequest) {
  const { model, prompt, references, ratio, resolution } = request;
  const edit = /^qwen-image-edit/i.test(model);
  const unified = /^qwen-image-[23]\./i.test(model);
  if (edit && !references.length) throw new ProviderError("Qwen Image Edit 需要参考图", 400);
  if (!edit && !unified && references.length) throw new ProviderError("该文生图模型不支持参考图，请选择 Qwen Image Edit 或 2.0 系列", 400);
  if (unified && /^qwen-image-2\.0/i.test(model) && !["1K", "2K"].includes(resolution)) throw new ProviderError("Qwen Image 2.0 请使用 1K 或 2K", 400);
  if ((edit || /^qwen-image-2\.0/i.test(model)) && references.length > 3) {
    throw new ProviderError("该千问图片模型最多支持 3 张参考图", 400);
  }
  const content = [...references.map(image => ({ image })), { text: prompt }];
  const response = await fetch(dashscopeRoot(auth.baseUrl) + "/services/aigc/multimodal-generation/generation", {
    method: "POST",
    headers: bearerHeaders(auth.apiKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      model,
      input: { messages: [{ role: "user", content }] },
      parameters: {
        n: 1, watermark: false,
        ...(unified ? { size: sizeFromRatio(resolution, ratio).replace("x", "*") } : {}),
      },
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error || data?.code) {
    throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
  }
  const images = imageUrls(asRecord(data?.output) || {});
  if (!images.length) throw new ProviderError("百炼未返回图片，请检查模型和内容审核结果");
  return { images };
}

/** 通义万相使用异步任务，千问部分型号使用同步多模态接口。 */
export const dashscopeImage: ImageProvider<"dashscope-image"> = {
  id: "dashscope-image",
  capability: "image",

  async generate(auth, request) {
    if (/^qwen-image-(?:edit|max|[23]\.)/i.test(request.model)) return qwenImage(auth, request);
    if (/^wan2\.(2|5)-i2i-/i.test(request.model)) {
      if (!request.references.length) throw new ProviderError("该万相图生图模型需要参考图", 400);
      const taskId = await submit(auth, "/services/aigc/image2image/image-synthesis", {
        model: request.model,
        input: { prompt: request.prompt, images: request.references },
        parameters: { n: 1, size: imageSize(request.model, request.ratio), watermark: false },
      });
      return { images: [], taskId };
    }
    if (!usesMessageProtocol(request.model) && request.references.length) {
      throw new ProviderError("当前百炼文生图接口无法传入参考图，请选择支持编辑的模型", 400);
    }
    const size = imageSize(request.model, request.ratio);
    const taskId = usesMessageProtocol(request.model)
      ? await submit(auth, "/services/aigc/image-generation/generation", {
          model: request.model,
          input: {
            messages: [
              {
                role: "user",
                content: [{ text: request.prompt }, ...request.references.map((image) => ({ image }))],
              },
            ],
          },
          parameters: { n: 1, size, watermark: false },
        })
      : await submit(auth, "/services/aigc/text2image/image-synthesis", {
          model: request.model,
          input: { prompt: request.prompt },
          parameters: { n: 1, size, watermark: false },
        });
    return { images: [], taskId };
  },

  async query(auth, taskId) {
    const result = await task(auth, taskId);
    const images = imageUrls(result.output);
    if (result.status === "failed" || (result.status === "completed" && !images.length)) {
      return { status: "failed", error: result.error || "生图失败" };
    }
    if (result.status === "completed") return { status: "completed", images };
    return { status: result.status };
  },
};

const T2V_SIZES: Record<string, Record<string, string>> = {
  "480P": { "16:9": "832*480", "9:16": "480*832", "1:1": "624*624" },
  "720P": { "16:9": "1280*720", "9:16": "720*1280", "1:1": "960*960", "4:3": "1088*832", "3:4": "832*1088" },
  "1080P": {
    "16:9": "1920*1080",
    "9:16": "1080*1920",
    "1:1": "1440*1440",
    "4:3": "1632*1248",
    "3:4": "1248*1632",
  },
};

function t2vSize(resolution: string, ratio: string) {
  const table = T2V_SIZES[resolution] || T2V_SIZES["720P"];
  return table[ratio] || table["16:9"];
}

/** 万相 2.7 起改为 media 数组，按角色区分首帧、尾帧和参考图。 */
function usesMediaInput(model: string) {
  return /wan2\.[7-9]|wan[3-9]/i.test(model);
}

function videoTask(
  model: string,
  prompt: string,
  resolution: string,
  ratio: string,
  images: string[],
  videos: string[],
  mode?: string,
) {
  const usableImages = mode === "text-to-video" ? [] : images;
  if(videos.length && !/r2v/i.test(model)) throw new ProviderError("当前万相模型不支持参考视频",400);
  if(/wan2\.6-r2v/i.test(model)){
    const reference_urls=[...usableImages,...videos];
    if(!reference_urls.length || reference_urls.length>5 || videos.length>3)throw new ProviderError("万相 2.6 需要 1–5 个参考素材，最多 3 个视频",400);
    return {path:"/services/aigc/video-generation/video-synthesis",input:{prompt,reference_urls},parameters:{size:t2vSize(resolution,ratio)}};
  }
  if(videos.length && !usesMediaInput(model))throw new ProviderError("该万相版本无法提交参考视频",400);
  if (usesMediaInput(model)) {
    const reference = /r2v/i.test(model) || mode === "multi-image-reference";
    const media = usableImages.map((url, index) => ({
      type: reference ? "reference_image" : index === 0 ? "first_frame" : "last_frame",
      url,
    }));
    for(const url of videos)media.push({type:"reference_video",url});
    if(!reference && media.length>2)throw new ProviderError("首尾帧最多两张",400);
    return {
      path: "/services/aigc/video-generation/video-synthesis",
      input: { prompt, ...(media.length ? { media: reference ? media : media.slice(0, 2) } : {}) },
      parameters: { resolution, ...(usableImages.length ? {} : { ratio }) },
    };
  }
  if (/kf2v/i.test(model)) {
    if (usableImages.length < 2) throw new ProviderError("首尾帧模型需要两张图：第一张首帧，第二张尾帧", 400);
    return {
      path: "/services/aigc/image2video/video-synthesis",
      input: { prompt, first_frame_url: usableImages[0], last_frame_url: usableImages[1] },
      parameters: { resolution },
    };
  }
  if (/i2v/i.test(model)) {
    if (!usableImages.length) throw new ProviderError("图生视频模型需要一张首帧图", 400);
    return {
      path: "/services/aigc/video-generation/video-synthesis",
      input: { prompt, img_url: usableImages[0] },
      parameters: { resolution },
    };
  }
  if (usableImages.length) throw new ProviderError("万相文生视频模型不接收参考图，带图请改用 i2v 模型", 400);
  return {
    path: "/services/aigc/video-generation/video-synthesis",
    input: { prompt },
    parameters: { size: t2vSize(resolution, ratio) },
  };
}

/** 设置页测试连接：读 OpenAI 兼容模式的模型列表，只验证鉴权。 */
export async function testDashscope(auth: ProviderAuth) {
  const root = dashscopeRoot(auth.baseUrl).replace(/\/api\/v1$/, "");
  const response = await fetch(`${root}/compatible-mode/v1/models`, {
    headers: bearerHeaders(auth.apiKey),
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ProviderError(errorMessage(data, response.status), response.status);
  }
}

/** 阿里云百炼通义万相视频：文生按尺寸、图生按分辨率，统一查 /tasks。 */
export const dashscopeVideo: VideoProvider<"dashscope-video"> = {
  id: "dashscope-video",
  capability: "video",

  async create(auth, request) {
    if(request.audios?.length)throw new ProviderError("当前万相协议未配置音频参考",400);
    const job = videoTask(
      request.model,
      request.prompt,
      request.resolution.toUpperCase(),
      request.ratio,
      request.images,
      request.videos??[],
      request.mode,
    );
    const taskId = await submit(auth, job.path, {
      model: request.model,
      input: job.input,
      parameters: { ...job.parameters, duration: request.duration, watermark: false, prompt_extend: true },
    });
    return { taskId };
  },

  async query(auth, taskId) {
    const result = await task(auth, taskId);
    const url = textOf(result.output.video_url);
    if (result.status === "failed" || (result.status === "completed" && !url)) {
      return { status: "failed", error: result.error || "视频生成失败" };
    }
    if (result.status === "completed") return { status: "completed", videos: [url] };
    return { status: result.status };
  },
};

/** Qwen TTS 使用同步多模态接口，音频地址在 output.audio.url。 */
export async function dashscopeSpeech({ auth, model, text, voice }: {
  auth: ProviderAuth; model: string; text: string; voice: string;
}) {
  const response = await fetch(dashscopeRoot(auth.baseUrl) + "/services/aigc/multimodal-generation/generation", {
    method: "POST",
    headers: bearerHeaders(auth.apiKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({ model, input: { text, voice: voice || "Cherry", language_type: "Auto" } }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error || data?.code) {
    throw new ProviderError(errorMessage(data, response.status), response.ok ? 502 : response.status);
  }
  const url = textOf(data?.output?.audio?.url);
  if (!/^https?:\/\//i.test(url)) throw new ProviderError("百炼未返回有效的语音地址");
  return url;
}
