import { NextResponse } from "next/server";
import { acceptAudioJob, executeAudioGeneration } from "@/lib/generation-jobs";
import { explainProtocolError } from "@/lib/model-error";
import { badRequest, readAuth } from "@/providers/route-utils";

type Body = {
  protocol?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  input?: string;
  prompt?: string;
  voice?: string;
  /** 画布传入后立即返回，生成在服务进程里继续，离开页面也能再取回。 */
  jobId?: string;
};

export const maxDuration = 300;

const AUDIO_PROTOCOLS = new Set([
  "openai-speech",
  "media-audio",
  "fal-audio",
  "replicate-audio",
]);

/** 按模型协议做文字转语音。OpenAI 兼容接口直接返回音频，媒体接口提交后再轮询。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const protocol = body.protocol?.trim() || "openai-speech";
  if (!AUDIO_PROTOCOLS.has(protocol)) {
    return badRequest(`不支持的语音协议：${protocol}`);
  }
  const auth = readAuth(body);
  const model = body.model?.trim();
  const input = body.input?.trim() || body.prompt?.trim();
  const voice = body.voice?.trim() || (protocol === "openai-speech" ? "alloy" : "");
  if (!auth) return badRequest("缺少 API Key");
  if (!model) return badRequest("缺少模型");
  if (!input) return badRequest("请先填写要朗读的文字");

  const job = { protocol, auth, model, text: input, voice };
  const jobId = body.jobId?.trim();
  if (jobId) {
    try {
      if (!(await acceptAudioJob(jobId, job))) return NextResponse.json({ ok: false, error: "任务号已用于其他请求" }, { status: 409 });
    } catch {
      return NextResponse.json({ ok: false, error: "无法登记任务，请检查本机临时目录后重试" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, jobId, detached: true });
  }

  try {
    const audio = await executeAudioGeneration(job);
    return NextResponse.json({ ok: true, audio });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "语音生成失败";
    const message = explainProtocolError(raw, protocol, model);
    const status = message === "渠道没有返回音频" || message.includes("渠道返回") ? 502 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
