import { NextResponse } from "next/server";
import { normalizeOllamaModels, splitOllamaBase } from "@/lib/ollama";

type Body = {
  baseUrl?: string;
};

function formatFetchError(error: unknown) {
  if (!(error instanceof Error)) return "无法连接 Ollama";
  const cause = (error as Error & { cause?: { code?: string } }).cause;
  const code = cause?.code || "";
  if (code === "ECONNREFUSED") return "Ollama 未启动，请先在本机打开 Ollama";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "无法解析 Ollama 地址";
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return "连接 Ollama 超时";
  if (error.name === "TimeoutError" || error.name === "AbortError") return "连接 Ollama 超时";
  if (error.message === "fetch failed") return "无法连接 Ollama，请确认地址和服务已启动";
  return error.message;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;

  let origin: string;
  try {
    origin = splitOllamaBase(body.baseUrl).origin;
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Ollama 地址无效" },
      { status: 400 },
    );
  }

  try {
    const response = await fetch(`${origin}/api/tags`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(
        { ok: false, error: `Ollama 返回 ${response.status}` },
        { status: response.status },
      );
    }
    const models = normalizeOllamaModels(data);
    return NextResponse.json({ ok: true, models });
  } catch (error) {
    return NextResponse.json({ ok: false, error: formatFetchError(error) }, { status: 502 });
  }
}
