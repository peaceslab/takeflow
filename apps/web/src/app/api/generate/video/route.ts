import { NextResponse } from "next/server";
import { acceptVideoJob } from "@/lib/generation-jobs";
import {
  clampVideoParams,
  videoConstraintError,
  modesFor,
  parseVideoGenerateMode,
  pickCompatibleVideoCapabilityMode,
  specForVideoModel,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";
import { findVideoProvider } from "@/providers/registry";
import { ProviderError } from "@/providers/types";
import { explainProtocolError } from "@/lib/model-error";
import { badRequest, providerFailure, readAuth } from "@/providers/route-utils";

type Body = {
  videoLimits?: import("@/lib/video-limits").VideoLimits;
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
    ? value.filter(
        (item): item is string =>
          typeof item === "string" && Boolean(item.trim()),
      )
    : [];

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const provider = findVideoProvider(body.protocol);
  const auth = readAuth(body);
  if (typeof body.model !== "string" || !body.model.trim())
    return badRequest("缺少模型 ID");
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!provider || !body.protocol)
    return badRequest(`不支持的视频协议：${body.protocol || "未指定"}`);
  if (!auth) return badRequest("缺少 API Key");
  if (!prompt) return badRequest("缺少 prompt");

  const requestedMode = parseVideoGenerateMode(body.mode);
  const rawImages = stringList(body.images);
  const rawVideos = stringList(body.videos);
  const rawAudios = stringList(body.audios);
  const counts = {
    imageCount: rawImages.length,
    videoCount: rawVideos.length,
    audioCount: rawAudios.length,
  };
  const channel = body.protocol==="token75-video" || /^https:\/\/(?:www\.)?token75\.com(?:\/|$)/i.test(
    body.baseUrl ?? "",
  )
    ? "token75"
    : undefined;
  const spec = specForVideoModel(
    body.model,
    channel,
    body.videoLimits,
    body.protocol,
  );
  if (body.mode && !requestedMode) return badRequest("不支持的生成模式");
  const error = videoConstraintError(spec, {
    ...counts,
    mode: requestedMode,
    resolution: body.resolution as string | undefined,
    duration: body.duration == null ? undefined : Number(body.duration),
    hasSound: body.hasSound === true,
  });
  if (error) return badRequest(error);
  const mode =
    requestedMode ??
    pickCompatibleVideoCapabilityMode(
      modesFor(spec, body.resolution ?? spec.defaultResolution),
      counts,
    );
  if (!mode) return badRequest("当前参考素材和所选生成模式不匹配");
  const images = rawImages,
    videos = rawVideos,
    audios = rawAudios;
  const params = clampVideoParams(
    {
      model: body.model,
      channel,
      resolution: body.resolution,
      ratio: body.ratio,
      duration: body.duration,
    },
    { hasImages: images.length > 0, limits: spec.limits },
  );

  const requestBody = {
    model: params.model,
    prompt,
    resolution: params.resolution,
    ratio: params.ratio,
    duration: spec.omitDuration ? undefined : params.duration,
    billing: spec.billing,
    omitDuration: spec.omitDuration,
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
      if (
        !(await acceptVideoJob(jobId, {
          protocol: body.protocol,
          auth,
          request: requestBody,
        }))
      )
        return NextResponse.json(
          { ok: false, error: "任务号已用于其他请求" },
          { status: 409 },
        );
    } catch {
      return NextResponse.json(
        { ok: false, error: "无法登记任务，请检查本机任务目录后重试" },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: true, jobId, detached: true });
  }

  try {
    const { taskId } = await provider.create(auth, requestBody);
    return NextResponse.json({ ok: true, taskId });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "提交视频任务失败";
    const explained = explainProtocolError(
      raw,
      body.protocol,
      requestBody.model,
    );
    return providerFailure(
      error instanceof ProviderError
        ? new ProviderError(explained, error.status)
        : new Error(explained),
      "提交视频任务失败",
    );
  }
}
