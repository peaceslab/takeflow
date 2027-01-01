import { editSchema, type AgentGraph, type GraphEdit } from "./agent-graph";
import { isAgentStatusText, normalizeApproval, type AgentApproval, type AgentApprovalJob } from "./agent-approval";
import { collectInvokedSkills } from "./agent-skill-text";
import { hydrateUserSkills, invokedUserSkills } from "./user-skills";
import { enabledMcpPayloads, hydrateMcpServers } from "./mcp-servers";
import { prepareAgentHistory, type AgentContextTurn } from "./agent-context";
import { normalizeInquiry, type AgentInquiry } from "./agent-inquiry";
import { chatModelId, chatRoute, type ChatParams } from "./chat-models";
import type { ImageGenParams } from "./image-models";
import { findCatalogModel, modelOptions, resolveModelTarget, selectionValue } from "./model-catalog";
import { loadChannelSettings, type ChannelSettingsState } from "./settings-store";
import { loadGenerateVideoParams } from "./tool-settings";
import type { VideoGenParams } from "./video-models";
import type { ConversationMessage, MessageAttachment } from "./types";

export type AgentStreamResult =
  | {
      ok: true;
      content: string;
      images: string[];
      videos: string[];
      inquiry?: AgentInquiry;
      approval?: AgentApproval;
    }
  | {
      ok: false;
      error: string;
      aborted?: boolean;
      content?: string;
      images?: string[];
      videos?: string[];
      inquiry?: AgentInquiry;
      approval?: AgentApproval;
    };

type AgentClientTurn = AgentContextTurn;

export type AgentStreamPatch = {
  content?: string;
  images?: string[];
  videos?: string[];
  inquiry?: AgentInquiry;
  approval?: AgentApproval;
};

export type AgentApprovalResumeInput = {
  approved: boolean;
  jobs: AgentApprovalJob[];
  resumeMessages: unknown[];
  toolName?: "generate_image" | "generate_video" | "mcp";
  duration?: number;
};

function parseNamedSse(chunk: string) {
  const events: Array<{ event: string; data: string }> = [];
  for (const block of chunk.split("\n\n")) {
    if (!block.trim()) continue;
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length) events.push({ event, data: dataLines.join("\n") });
  }
  return events;
}

/** 工具里选的模型被停用或渠道被删时，改用同用途的第一个可用模型。 */
function availableSelection(
  settings: ChannelSettingsState,
  capability: "image" | "video",
  current: { channel: string; model: string },
) {
  const options = modelOptions(settings, capability);
  const value = selectionValue(current.channel, current.model);
  if (!options.length || options.some((item) => item.value === value)) {
    return { channel: current.channel, model: current.model };
  }
  return { channel: options[0].channelId, model: options[0].model.id };
}

export function agentTurnFromMessage(message: {
  role: "user" | "assistant";
  content: string;
  attachments?: MessageAttachment[];
}): AgentClientTurn {
  return {
    role: message.role,
    content: message.content,
    attachments: message.attachments,
  };
}

export async function streamAgent(
  history: ConversationMessage[],
  current: { content: string; attachments?: MessageAttachment[] },
  chatParams: ChatParams,
  imageParams: ImageGenParams,
  onUpdate: (patch: AgentStreamPatch) => void,
  resume?: AgentApprovalResumeInput,
  videoParams: VideoGenParams = loadGenerateVideoParams(),
  canvas?: { graph: AgentGraph; onEdit: (edit: GraphEdit) => void; onText: (note: { name: string; text: string }) => void },
  signal?: AbortSignal,
): Promise<AgentStreamResult> {
  const prepared = prepareAgentHistory(history, current);
  await Promise.all([hydrateUserSkills(), hydrateMcpServers()]);
  const invokedSkills = collectInvokedSkills(history, current);
  const channels = loadChannelSettings();
  const channel = chatRoute(chatParams);
  if (channel === "ollama") {
    if (!channels.ollama.enabled || !channels.ollama.models.some(m => m.enabled && m.id === chatParams.model)) {
      throw new Error("请先启用 Ollama 渠道和对话模型。");
    }
  } else {
    const chat = resolveModelTarget(channels, "chat", chatParams.channel, chatParams.model);
    if (!chat.ok) throw new Error(chat.error);
  }
  const { channel: customChannel, model: customModel } =
    channel === "custom" ? findCatalogModel(channels, chatParams.channel, chatParams.model) : {};
  imageParams = { ...imageParams, ...availableSelection(channels, "image", imageParams) };
  videoParams = { ...videoParams, ...availableSelection(channels, "video", videoParams) };
  const imageTarget = resolveModelTarget(channels, "image", imageParams.channel, imageParams.model);
  const videoTarget = resolveModelTarget(channels, "video", videoParams.channel, videoParams.model);
  let response: Response;
  try {
    response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        channel,
        ollama: { baseUrl: channels.ollama.baseUrl },
        chatParams,
        imageParams,
        videoParams,
        manju: channel === "manju" ? { baseUrl: channels.manju.baseUrl, apiKey: channels.manju.apiKey } : undefined,
        custom: customChannel
          ? {
              baseUrl: customChannel.baseUrl,
              apiKey: customChannel.apiKey,
              label: `${customChannel.name} · ${customModel?.name || chatParams.model || "自定义模型"}`,
            }
          : undefined,
        imageTarget: imageTarget.ok ? imageTarget.target : undefined,
        imageTargetError: imageTarget.ok ? undefined : imageTarget.error,
        videoTarget: videoTarget.ok ? videoTarget.target : undefined,
        videoTargetError: videoTarget.ok ? undefined : videoTarget.error,
        brief: prepared.brief,
        olderSummary: prepared.olderSummary,
        messages: prepared.messages,
        skills: invokedSkills,
        userSkills: invokedUserSkills(invokedSkills),
        mcpServers: enabledMcpPayloads(),
        model: chatModelId(chatParams),
        approvalResume: resume,
        canvas: Boolean(canvas),
        graph: canvas?.graph,
      }),
    });
  } catch (error) {
    const aborted = Boolean(signal?.aborted) || (error instanceof Error && error.name === "AbortError");
    return {
      ok: false,
      aborted,
      error: aborted ? "已停止生成" : error instanceof Error ? error.message : "Agent 失败",
    };
  }

  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, error: data?.error || `Agent 失败（${response.status}）` };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finished = false;
  let hasReply = false;
  let edit: GraphEdit | undefined;
  const images: string[] = [];
  const videos: string[] = [];
  let inquiry: AgentInquiry | undefined;
  let approval: AgentApproval | undefined;

  const snapshot = () => ({
    content,
    images: images.length ? [...images] : undefined,
    videos: videos.length ? [...videos] : undefined,
    inquiry,
    approval,
  });

  const apply = (event: string, raw: string) => {
    const data = JSON.parse(raw) as {
      edit?: unknown;
      text?: string;
      name?: string;
      content?: string;
      images?: string[];
      videos?: string[];
      error?: string;
      inquiry?: unknown;
      approval?: unknown;
    };
    if (event === "status" && data.text) {
      if (!hasReply) {
        content = data.text;
        onUpdate(snapshot());
      }
    }
    if (event === "delta" && typeof data.text === "string") {
      hasReply = true;
      content = data.text;
      onUpdate(snapshot());
    }
    if (event === "images" && data.images?.length) {
      images.push(...data.images);
      onUpdate(snapshot());
    }
    if (event === "videos" && data.videos?.length) {
      videos.push(...data.videos);
      onUpdate(snapshot());
    }
    if (event === "canvas_edit" && canvas) edit = editSchema.parse(data.edit);
    if (event === "canvas_text" && data.text) {
      canvas?.onText({ name: data.name || "文本", text: data.text });
    }
    if (event === "ask") {
      inquiry = normalizeInquiry(data.inquiry) || normalizeInquiry(data);
      onUpdate(snapshot());
    }
    if (event === "approval") {
      approval = normalizeApproval(data.approval) || normalizeApproval(data);
      onUpdate(snapshot());
    }
    if (event === "done") {
      finished = true;
      content = data.content || (hasReply ? content : "");
      if (data.images?.length) images.push(...data.images.filter((item) => !images.includes(item)));
      if (data.videos?.length) videos.push(...data.videos.filter((item) => !videos.includes(item)));
      inquiry = normalizeInquiry(data.inquiry) || inquiry;
      approval = normalizeApproval(data.approval) || approval;
      onUpdate(snapshot());
    }
    if (event === "error") {
      throw new Error(data.error || "Agent 失败");
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const item of parseNamedSse(`${parts.join("\n\n")}\n\n`)) {
        apply(item.event, item.data);
      }
    }
    buffer += decoder.decode();
    for (const item of parseNamedSse(buffer)) {
      apply(item.event, item.data);
    }
    signal?.throwIfAborted();
    if (!finished) throw new Error("连接中断，回复未完成，请重试");
    if (edit) canvas?.onEdit(edit);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    const aborted = Boolean(signal?.aborted) || (error instanceof Error && error.name === "AbortError");
    const reason = error instanceof Error ? error.message : "对话失败";
    const partial = hasReply && !isAgentStatusText(content) ? content.trim() : "";
    return {
      ok: false,
      aborted,
      error: aborted ? "已停止生成" : [partial, reason].filter(Boolean).join("\n\n"),
      content: aborted ? [partial, "已停止生成"].filter(Boolean).join("\n\n") : partial,
      images,
      videos,
      inquiry,
      approval,
    };
  }

  return { ok: true, content, images, videos, inquiry, approval };
}

export function priorAgentTurns(messages: ConversationMessage[]) {
  return prepareAgentHistory(messages, { content: "" }).messages;
}
