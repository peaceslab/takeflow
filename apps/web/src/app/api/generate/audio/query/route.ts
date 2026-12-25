import { NextResponse } from "next/server";
import { mediaAudio } from "@/providers/media";
import { badRequest, providerFailure, readAuth } from "@/providers/route-utils";

type Body = { protocol?: string; baseUrl?: string; apiKey?: string; taskId?: string };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const auth = readAuth(body);
  const taskId = body.taskId?.trim();
  if ((body.protocol?.trim() || "media-audio") !== "media-audio") {
    return badRequest("这个语音协议不能查询任务");
  }
  if (!auth) return badRequest("缺少 API Key");
  if (!taskId) return badRequest("缺少任务 ID");

  try {
    return NextResponse.json({ ok: true, ...(await mediaAudio.query(auth, taskId)) });
  } catch (error) {
    return providerFailure(error, "查询语音结果失败");
  }
}
