import { NextResponse } from "next/server";
import { specForModel, fixedSeedreamTier, clampImageParams, isMjImagine } from "@/lib/image-models";
import type { ImageQuality, ImageRatio, ImageResolution } from "@/lib/image-models";
import { acceptImageJob, executeImageGeneration } from "@/lib/generation-jobs";
import { findImageProvider } from "@/providers/registry";
import { ProviderError } from "@/providers/types";
import { explainProtocolError } from "@/lib/model-error";
import { badRequest, providerFailure, readAuth } from "@/providers/route-utils";

type Body = {
  channelId?: string;
  protocol?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  prompt?: string;
  resolution?: ImageResolution;
  ratio?: ImageRatio;
  quality?: ImageQuality;
  count?: number;
  references?: unknown[];
  /** ComfyUI 这类本机协议要带的工作流 JSON。 */
  workflow?: string;
  /** 画布传入后立即返回，生成在服务进程里继续，离开页面也能再取回。 */
  jobId?: string;
};

export const maxDuration = 300;

/** 按协议出图。张数在这里并发展开，协议实现只管一张。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const provider = findImageProvider(body.protocol);
  const auth = readAuth(body);
  const prompt = body.prompt?.trim();
  const model = body.model?.trim();
  if (!provider || !body.protocol) return badRequest(`不支持的生图协议：${body.protocol || "未指定"}`);
  if (!auth) return badRequest("缺少 API Key");
  if (!prompt) return badRequest("缺少 prompt");
  if (!model) return badRequest("缺少模型");

  const input = {
    channelId: body.channelId,
    protocol: body.protocol,
    auth,
    model,
    prompt,
    resolution: body.resolution || "1K",
    ratio: body.ratio || "1:1",
    quality: body.quality || "low",
    count: Math.min(4, Math.max(1, Math.round(Number(body.count) || 1))),
    references: (body.references || []).filter(
      (item): item is string => typeof item === "string" && Boolean(item.trim()),
    ),
    workflow: typeof body.workflow === "string" ? body.workflow : undefined,
  };
  const spec = specForModel(model);
  if (body.protocol === "mj-proxy" && !isMjImagine(model)) return badRequest("Midjourney Proxy 仅适用于 mj-imagine");
  if (spec.maxReferences !== undefined && input.references.length > spec.maxReferences) {
    return badRequest(spec.maxReferences ? model + " 最多支持 " + spec.maxReferences + " 张参考图" : model + " 当前仅支持文字生成，请移除参考图");
  }
  if (fixedSeedreamTier(model) || isMjImagine(model)) {
    const params = clampImageParams({model, resolution: input.resolution, ratio: input.ratio});
    input.resolution=params.resolution;
    input.ratio=params.ratio;
  }
  const jobId = body.jobId?.trim();
  if (jobId) {
    try {
      if (!(await acceptImageJob(jobId, input))) return NextResponse.json({ ok: false, error: "任务号已用于其他请求" }, { status: 409 });
    } catch {
      return NextResponse.json({ ok: false, error: "无法登记任务，请检查本机任务目录后重试" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, jobId, detached: true });
  }

  try {
    const started = await executeImageGeneration(input);
    return NextResponse.json({ ok: true, images: started.images, taskIds: started.taskIds });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "生图请求失败";
    const explained = explainProtocolError(raw, input.protocol, input.model, input.channelId);
    return providerFailure(
      error instanceof ProviderError ? new ProviderError(explained, error.status) : new Error(explained),
      "生图请求失败",
    );
  }
}
