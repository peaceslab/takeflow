import { graphSchema } from "@/lib/agent-graph";
import { NextResponse } from "next/server";
import { sanitizeUserSkillPayloads } from "@/lib/agent-skills";
import { sanitizeMcpServerPayloads } from "@/lib/mcp-connect";
import { runTakeFlowAgent, type AgentRuntimeInput } from "@/lib/agent-runtime";
import { explainModelError } from "@/lib/model-error";
import { chatModelId, chatRoute, clampChatParams, type ChatParams } from "@/lib/chat-models";
import type { ImageGenParams } from "@/lib/image-models";
import { DEFAULT_VIDEO_PARAMS, type VideoGenParams } from "@/lib/video-models";

export const maxDuration = 800;

type Body = AgentRuntimeInput;

function encodeEvent(type: string, data: unknown) {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<Body>;
  const origin = new URL(request.url).origin;
  const imageParams = body.imageParams as ImageGenParams | undefined;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const approvalResume = body.approvalResume;

  if (!body.chatParams || !imageParams) {
    return NextResponse.json({ error: "缺少 Agent 参数" }, { status: 400 });
  }
  const chatParams = clampChatParams(body.chatParams as Partial<ChatParams>);
  const channel = chatRoute(chatParams);
  if (channel === "manju" && !body.manju?.apiKey?.trim()) {
    return NextResponse.json({ error: "还没有配置漫剧猫 API Key" }, { status: 400 });
  }
  if (channel === "custom") {
    if (!body.custom?.baseUrl?.trim() || !body.custom?.apiKey?.trim()) {
      return NextResponse.json({ error: "这个对话模型所在的渠道还没有配置地址和 API Key" }, { status: 400 });
    }
    if (!chatModelId(chatParams)) {
      return NextResponse.json({ error: "请先选择一个对话模型" }, { status: 400 });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (type: string, data: unknown) => {
        controller.enqueue(encoder.encode(encodeEvent(type, data)));
      };
      try {
        await runTakeFlowAgent(
          {
            origin,
            channel,
            ollama: body.ollama,
            chatParams,
            imageParams,
            videoParams: (body.videoParams as VideoGenParams | undefined) || DEFAULT_VIDEO_PARAMS,
            manju: {
              baseUrl: body.manju?.baseUrl || "",
              apiKey: body.manju?.apiKey || "",
            },
            custom: body.custom
              ? {
                  baseUrl: body.custom.baseUrl || "",
                  apiKey: body.custom.apiKey || "",
                  label: body.custom.label,
                }
              : undefined,
            imageTarget: body.imageTarget,
            imageTargetError: body.imageTargetError,
            videoTarget: body.videoTarget,
            videoTargetError: body.videoTargetError,
            brief: body.brief,
            olderSummary: body.olderSummary,
            messages,
            skills: Array.isArray(body.skills) ? body.skills.filter((item) => typeof item === "string") : [],
            userSkills: sanitizeUserSkillPayloads(body.userSkills),
            mcpServers: sanitizeMcpServerPayloads(body.mcpServers),
            approvalResume,
            canvas: body.canvas === true,
            graph: body.canvas === true ? graphSchema.safeParse(body.graph).data : undefined,
            abortSignal: request.signal,
          },
          (event) => send(event.type, event),
        );
      } catch (error) {
        if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
          return;
        }
        console.error("[agent]", error);
        send("error", {
          type: "error",
          error: explainModelError(error),
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
