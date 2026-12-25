import { NextResponse } from "next/server";
import { manjuHeaders, splitManjuBase } from "@/lib/manju";

type Body = {
  baseUrl?: string;
  apiKey?: string;
};

export async function POST(request: Request) {
  const body = (await request.json()) as Body;
  const apiKey = body.apiKey?.trim();
  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "缺少 API Key" }, { status: 400 });
  }

  const { v1 } = splitManjuBase(body.baseUrl);
  try {
    const response = await fetch(`${v1}/media/status?task_id=0`, {
      method: "GET",
      signal: AbortSignal.timeout(15000),
      headers: manjuHeaders(apiKey),
    });
    if (response.status === 401 || response.status === 403) {
      return NextResponse.json({ ok: false, error: "API Key 无效或没有权限" }, { status: 401 });
    }
    const data = (await response.json().catch(() => null)) as { code?: number; msg?: string } | null;
    if (Number(data?.code) === 401 || Number(data?.code) === 403) {
      return NextResponse.json({ ok: false, error: "API Key 无效或没有权限" }, { status: 401 });
    }
    if (!response.ok || !data || typeof data !== "object" || Array.isArray(data)) {
      return NextResponse.json(
        { ok: false, error: "未能验证渠道，请检查地址和服务状态（HTTP " + response.status + "）" },
        { status: 502 },
      );
    }
    if (data.code != null && ![0, 200].includes(Number(data.code))) {
      return NextResponse.json({ ok: false, error: "渠道可达，但测试任务未通过。请核对密钥与接口权限。" }, { status: 422 });
    }
    return NextResponse.json({
      ok: true,
      message: "任务查询接口已响应。各模型的调用权限请在渠道中确认。",
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "无法连接漫剧猫" },
      { status: 502 },
    );
  }
}
