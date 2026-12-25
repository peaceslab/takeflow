import { NextResponse } from "next/server";
import { manjuError, manjuHeaders, splitManjuBase } from "@/lib/manju";
import { badRequest, readAuth } from "@/providers/route-utils";

type Body = {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** 媒体接口的 TTS 音色。画布按模型拉取，失败时由调用方改用平台默认音色。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const auth = readAuth(body);
  const model = body.model?.trim();
  if (!auth) return badRequest("缺少 API Key");
  if (!model) return badRequest("缺少模型");

  const { v1 } = splitManjuBase(auth.baseUrl);
  const response = await fetch(`${v1}/skills/voices?model=${encodeURIComponent(model)}`, {
    headers: manjuHeaders(auth.apiKey),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    return NextResponse.json({ ok: false, error: manjuError(data, response.status) }, { status: response.status });
  }
  const record = asRecord(data);
  const list = Array.isArray(record?.voices) ? record.voices : [];
  const voices = list.flatMap((item) => {
    const voice = asRecord(item);
    const value = typeof voice?.voice_id === "string" ? voice.voice_id.trim() : "";
    if (!value) return [];
    const name = typeof voice?.name === "string" ? voice.name.trim() : "";
    return [{ value, label: name || value }];
  });
  return NextResponse.json({ ok: true, voices });
}
