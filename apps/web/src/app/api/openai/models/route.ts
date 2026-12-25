import { NextResponse } from "next/server";
import { parseOpenAIModelIds, splitOpenAIBase } from "@/lib/custom-channels";
import { errorMessage } from "@/lib/upstream";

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

  let v1 = "";
  try {
    v1 = splitOpenAIBase(body.baseUrl).v1;
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Base URL 无效" },
      { status: 400 },
    );
  }

  try {
    const response = await fetch(`${v1}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(
        { ok: false, error: errorMessage(data, response.status) },
        { status: response.status },
      );
    }
    return NextResponse.json({ ok: true, models: parseOpenAIModelIds(data) });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "无法连接这个渠道",
      },
      { status: 502 },
    );
  }
}
