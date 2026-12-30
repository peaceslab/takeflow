import { NextResponse } from "next/server";
import { acceptVideoJob } from "@/lib/generation-jobs";
import {
  clampVideoParams,
  inferVideoGenerateMode,
  isVideoCapabilityModeCompatible,
  parseVideoGenerateMode,
  pickCompatibleVideoCapabilityMode,
  specForVideoModel,
  videoCapabilities,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";
import { findVideoProvider } from "@/providers/registry";
import { ProviderError } from "@/providers/types";
import { explainProtocolError } from "@/lib/model-error";
import { badRequest, providerFailure, readAuth } from "@/providers/route-utils";

type Body = {
  protocol?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  prompt?: string;
  resolution?: VideoResolution;
  ratio?: VideoRatio;
  duration?: number;
  images?: unknown[];
  videos?: unknown[];
  audios?: unknown[];
  mode?: string;
  hasSound?: boolean;
  /** ComfyUI 这类本机协议要带的工作流 JSON。 */
  workflow?: string;
  /** 画布传入后立即返回，生成在服务进程里继续，离开页面也能再取回。 */
  jobId?: string;
};

const stringList = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : [];

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const provider = findVideoProvider(body.protocol);
  const auth = readAuth(body);
  const prompt = body.prompt?.trim();
  if (!provider || !body.protocol) return badRequest(`不支持的视频协议：${body.protocol || "未指定"}`);
  if (!auth) return badRequest("缺少 API Key");
  if (!prompt) return badRequest("缺少 prompt");

  const requestedMode = parseVideoGenerateMode(body.mode);
  const rawImages = requestedMode === "text-to-video" ? [] : stringList(body.images);
  const rawVideos = stringList(body.videos);
  const rawAudios = stringList(body.audios);
  const counts = {
    imageCount: rawImages.length,
    videoCount: rawVideos.length,
    audioCount: rawAudios.length,
  };
  // 服务端不信任前端：用量表重新核一遍，图片、视频、音频一起判。
  const modeConfigs = videoCapabilities(body.model, body.protocol).modes;
  if (requestedMode) {
    const requestedConfig = modeConfigs.find((item) => item.value === requestedMode);
    if (!requestedConfig || !isVideoCapabilityModeCompatible(requestedConfig, counts)) {
      return badRequest("当前参考素材和所选生成模式不匹配");
    }
  }
  const mode =
    requestedMode ??
    pickCompatibleVideoCapabilityMode(modeConfigs, counts) ??
    ((counts.videoCount > 0 || counts.audioCount > 0)
      ? undefined
      : inferVideoGenerateMode(counts.imageCount, body.model, body.protocol));
  if (!mode) return badRequest("当前模型不支持参考视频或参考音频，请调整参考素材");

  const images = mode === "text-to-video" ? [] : rawImages;
  const videos = mode === "text-to-video" ? [] : rawVideos;
  const audios = rawAudios;
  const spec = specForVideoModel(body.model);
  if (!images.length && spec.textResolutions && body.resolution && !spec.textResolutions.includes(body.resolution)) {
    return badRequest(
      `${spec.name} 文生视频只支持 ${spec.textResolutions.join(" / ")}，请调整分辨率，或先上传参考图。`,
    );
  }
  const params = clampVideoParams(
    { model: body.model, resolution: body.resolution, ratio: body.ratio, duration: body.duration },
    { hasImages: images.length > 0 },
  );

  const requestBody = {
    model: params.model,
    prompt,
    resolution: params.resolution,
    ratio: params.ratio,
    duration: params.duration,
    images,
    videos,
    audios,
    mode,
    hasSound: typeof body.hasSound === "boolean" ? body.hasSound : undefined,
    workflow: typeof body.workflow === "string" ? body.workflow : undefined,
  };
  const jobId = body.jobId?.trim();
  if (jobId) {
    try {
      if (!(await acceptVideoJob(jobId, { protocol: body.protocol, auth, request: requestBody }))) return NextResponse.json({ ok: false, error: "任务号已用于其他请求" }, { status: 409 });
    } catch {
      return NextResponse.json({ ok: false, error: "无法登记任务，请检查本机临时目录后重试" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, jobId, detached: true });
  }

  try {
    const { taskId } = await provider.create(auth, requestBody);
    return NextResponse.json({ ok: true, taskId });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "提交视频任务失败";
    const explained = explainProtocolError(raw, body.protocol, requestBody.model);
    return providerFailure(
      error instanceof ProviderError ? new ProviderError(explained, error.status) : new Error(explained),
      "提交视频任务失败",
    );
  }
}
