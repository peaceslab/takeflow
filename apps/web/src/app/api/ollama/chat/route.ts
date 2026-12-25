import { NextResponse } from "next/server";
import { hasChatPayload } from "@/lib/attachments";
import { splitOllamaBase } from "@/lib/ollama";

type ChatMessage = {
  role?: string;
  content?: unknown;
};

type Body = {
  baseUrl?: string;
  model?: string;
  messages?: ChatMessage[];
  stream?: boolean;
};

export const maxDuration = 300;

function formatFetchError(error: unknown) {
  if (!(error instanceof Error)) return "对话请求失败";
  const cause = (error as Error & { cause?: { code?: string } }).cause;
  const code = cause?.code || "";
  if (code === "ECONNREFUSED") return "Ollama 未启动，请先在本机打开 Ollama";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "无法解析 Ollama 地址";
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return "连接 Ollama 超时";
  if (error.message === "fetch failed") return "无法连接 Ollama，请确认本机服务仍在运行";
  return error.message;
}

async function callChat(input: {
  v1: string;
  model: string;
  messages: ChatMessage[];
  stream: boolean;
}) {
  return fetch(`${input.v1}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: input.model,
      messages: input.messages,
      stream: input.stream,
    }),
  });
}

export async function POST(request: Request) {
  const body = (await request.json()) as Body;
  const model = body.model?.trim();
  const messages = (body.messages || []).filter((item) => item.role && hasChatPayload(item.content));
  let stream = body.stream !== false;

  let v1: string;
  try {
    v1 = splitOllamaBase(body.baseUrl).v1;
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Ollama 地址无效" },
      { status: 400 },
    );
  }

  if (!model) {
    return NextResponse.json({ ok: false, error: "缺少本地模型" }, { status: 400 });
  }
  if (messages.length === 0) {
    return NextResponse.json({ ok: false, error: "缺少对话内容" }, { status: 400 });
  }

  const payload = { v1, model, messages };

  try {
    let response: Response;
    try {
      response = await callChat({ ...payload, stream });
    } catch (error) {
      if (!stream) throw error;
      stream = false;
      response = await callChat({ ...payload, stream: false });
    }

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      const message =
        (data as { error?: { message?: string } | string } | null)?.error &&
        typeof (data as { error?: { message?: string } | string }).error === "object"
          ? (data as { error: { message?: string } }).error.message
          : typeof (data as { error?: string } | null)?.error === "string"
            ? (data as { error: string }).error
            : `Ollama 返回 ${response.status}`;
      if (stream) {
        try {
          stream = false;
          response = await callChat({ ...payload, stream: false });
          if (response.ok) {
            const fallback = await response.json().catch(() => null);
            const content = fallback?.choices?.[0]?.message?.content || "";
            if (content) return NextResponse.json({ ok: true, content, data: fallback });
          }
        } catch {
          // 用第一次的错误
        }
      }
      return NextResponse.json({ ok: false, error: message || "对话失败" }, { status: response.status });
    }

    if (stream && response.body) {
      return new Response(response.body, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
        },
      });
    }

    const data = await response.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content || "";
    return NextResponse.json({ ok: true, content, data });
  } catch (error) {
    return NextResponse.json({ ok: false, error: formatFetchError(error) }, { status: 502 });
  }
}
