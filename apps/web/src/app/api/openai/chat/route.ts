import { NextResponse } from "next/server";
import { hasChatPayload, normalizeChatImageUrl } from "@/lib/attachments";
import { splitOpenAIBase } from "@/lib/custom-channels";
import { errorMessage } from "@/lib/upstream";

type ChatMessage = {
  role?: string;
  content?: unknown;
};

type Body = {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  messages?: ChatMessage[];
  stream?: boolean;
};

export const maxDuration = 300;

function formatFetchError(error: unknown) {
  if (!(error instanceof Error)) return "对话请求失败";
  const cause = (error as Error & { cause?: { code?: string } }).cause;
  const code = cause?.code || "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "无法解析渠道地址";
  if (code === "ECONNRESET" || code === "UND_ERR_SOCKET") return "渠道连接被断开，请重试";
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return "连接渠道超时";
  if (error.message === "fetch failed") return "无法连接这个渠道，请检查地址和网络";
  return error.message;
}

function rewriteChatMessages(messages: ChatMessage[], origin: string): ChatMessage[] {
  return messages.map((item) => {
    if (!Array.isArray(item.content)) return item;
    return {
      ...item,
      content: item.content
        .map((part) => {
          if (!part || typeof part !== "object") return part;
          const rec = part as { type?: string; image_url?: { url?: string } | string };
          if (rec.type !== "image_url") return part;
          const raw = typeof rec.image_url === "string" ? rec.image_url : rec.image_url?.url || "";
          const url = normalizeChatImageUrl(raw, origin);
          if (!url || url.startsWith("/")) return null;
          return { type: "image_url", image_url: { url } };
        })
        .filter(Boolean),
    };
  });
}

async function callChat(input: {
  v1: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  stream: boolean;
}) {
  return fetch(`${input.v1}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: input.model,
      messages: input.messages,
      stream: input.stream,
    }),
  });
}

export async function POST(request: Request) {
  const body = (await request.json()) as Body;
  let origin = "";
  let v1 = "";
  try {
    const base = splitOpenAIBase(body.baseUrl);
    origin = base.origin;
    v1 = base.v1;
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Base URL 无效" },
      { status: 400 },
    );
  }
  const apiKey = body.apiKey?.trim();
  const model = body.model?.trim();
  const messages = rewriteChatMessages(
    (body.messages || []).filter((item) => item.role && hasChatPayload(item.content)),
    origin,
  ).filter((item) => item.role && hasChatPayload(item.content));
  let stream = body.stream !== false;

  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "缺少 API Key" }, { status: 400 });
  }
  if (!model) {
    return NextResponse.json({ ok: false, error: "缺少模型 ID" }, { status: 400 });
  }
  if (messages.length === 0) {
    return NextResponse.json({ ok: false, error: "缺少对话内容" }, { status: 400 });
  }

  const payload = { v1, apiKey, model, messages };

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
      const message = errorMessage(data, response.status);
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
          // 保留第一次的错误
        }
      }
      return NextResponse.json({ ok: false, error: message }, { status: response.status });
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
