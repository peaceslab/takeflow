import { NextResponse } from "next/server";
import { channelTests } from "@/providers/registry";
import { badRequest, providerFailure, readAuth } from "@/providers/route-utils";

type Body = { channelId?: string; baseUrl?: string; apiKey?: string };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const test = body.channelId && Object.hasOwn(channelTests, body.channelId) ? channelTests[body.channelId] : null;
  const auth = readAuth(body);
  if (!test) return badRequest(`不支持测试的渠道：${body.channelId || "未指定"}`);
  if (!auth) return badRequest("缺少 API Key");
  try {
    await test(auth);
    return NextResponse.json({ ok: true, message: "连接成功，密钥有效。" });
  } catch (error) {
    return providerFailure(error, "连接失败");
  }
}
