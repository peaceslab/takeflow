import { NextResponse } from "next/server";
import { findImageProvider } from "@/providers/registry";
import { badRequest, providerFailure, readAuth } from "@/providers/route-utils";

type Body = { protocol?: string; baseUrl?: string; apiKey?: string; taskId?: string };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const provider = findImageProvider(body.protocol);
  const auth = readAuth(body);
  const taskId = body.taskId?.trim();
  if (!provider?.query) return badRequest(`协议 ${body.protocol || "未指定"} 不支持查询任务`);
  if (!auth) return badRequest("缺少 API Key");
  if (!taskId) return badRequest("缺少任务 ID");

  try {
    return NextResponse.json({ ok: true, ...(await provider.query(auth, taskId)) });
  } catch (error) {
    return providerFailure(error, "查询生图结果失败");
  }
}
