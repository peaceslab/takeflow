"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { useGroupRunController } from "@canvas/hooks/flow/useGroupRunController";
import { useGraphEdit } from "./useGraphEdit";
import type { Edge, Node, Viewport } from "@xyflow/react";
import type { AgentApprovalConfirm } from "@/components/agent-approval";
import { approvalJobs, keepAgentNarrative, type AgentApproval } from "@/lib/agent-approval";
import { streamAgent, type AgentStreamPatch } from "@/lib/agent-chat";
import { applyInquiryAnswers, formatInquiryReply } from "@/lib/agent-inquiry";
import { clampChatParams, DEFAULT_CHAT_PARAMS, type ChatParams } from "@/lib/chat-models";
import { readSetting, readWorkspaceMeta, writeSetting } from "@/lib/db";
import { clampImageCount, clampImageParams, type ImageQuality, type ImageRatio, type ImageResolution } from "@/lib/image-models";
import { hydrateChannelSettings } from "@/lib/settings-store";
import { hydrateToolSettings, loadGenerateImageParams, loadGenerateVideoParams } from "@/lib/tool-settings";
import { hydrateUserSkills } from "@/lib/user-skills";
import { hydrateMcpServers } from "@/lib/mcp-servers";
import type { ConversationMessage, MessageAttachment } from "@/lib/types";
import {
  clampVideoDuration,
  clampVideoParams,
  specForVideoModel,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";
import { useAgentNodePlacement } from "@canvas/hooks/agent/useAgentNodePlacement";
import { keepLocally } from "@canvas/lib/idb/generation-history";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { portableUrl } from "@canvas/lib/idb/local-generate";
import { createFlowEdge } from "@canvas/lib/flow/edgeFactory";
import { createFlowNode } from "@canvas/lib/flow/nodeFactory";
import { plainTextToRichTextDoc } from "@canvas/lib/flow/textNodeRichText";
import { toCreateEdgeCommand, toCreateNodeCommand } from "@canvas/lib/flow/toCanvasCommands";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";

const HISTORY_LIMIT = 60;

type CanvasAgentState = { messages: ConversationMessage[]; chatParams: ChatParams };

type SelectionContext = { note: string; attachments: MessageAttachment[]; sourceIds: string[] };

export type CanvasAgentHost = {
  runner: ReturnType<typeof useGroupRunController>;
  canvasId: string;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  canEdit: boolean;
  dispatchCommands: (actions: readonly CanvasAction[]) => void;
  getViewport: () => Viewport;
  fitView: (options?: { nodes?: {id:string}[]; padding?: number; duration?: number; maxZoom?: number }) => void;
  dispatchCommand: (action: CanvasAction) => void;
};

function textOf(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

async function videoPosterFrame(url: string) {
  const src = await portableUrl(url).catch(() => url);
  return new Promise<string>((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    const finish = (value: string) => {
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(""), 4000);
    video.onerror = () => {
      window.clearTimeout(timer);
      finish("");
    };
    video.onloadeddata = () => {
      const target = Number.isFinite(video.duration) ? Math.min(0.1, Math.max(video.duration - 0.05, 0)) : 0.1;
      try {
        video.currentTime = target;
      } catch {
        window.clearTimeout(timer);
        finish("");
      }
    };
    video.onseeked = () => {
      window.clearTimeout(timer);
      if (!video.videoWidth || !video.videoHeight) {
        finish("");
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        finish("");
        return;
      }
      context.drawImage(video, 0, 0);
      finish(canvas.toDataURL("image/jpeg", 0.82));
    };
    video.src = src;
  });
}

function mimeOf(url: string, fallback: string) {
  return /^data:([^;,]+)/.exec(url)?.[1] || fallback;
}

// 与画布节点保持一致，第一项是主图或主视频。
function primaryMediaUrl(result: string) {
  const url = textOf(parseMediaObjects(result)[0]?.url);
  return /^(?:https?:\/\/|\/(?!\/)|blob:|data:(?:image|video)\/)/i.test(url) ? url : "";
}

async function referenceImage(result: string) {
  const url = primaryMediaUrl(result);
  if (!url) return "";
  const src = await portableUrl(url).catch(() => "");
  return /^(?:https?:\/\/|data:image\/[\w.+-]+;base64,[A-Za-z0-9+/]+={0,2}$)/i.test(src) ? src : "";
}

// 旧版曾将整个 result 数组存入 dataUrl。历史消息也会进入下一轮请求。
async function repairReferences(message: ConversationMessage): Promise<ConversationMessage> {
  if (!message.attachments?.some(item => item.kind === "image" && item.dataUrl?.trimStart().startsWith("["))) {
    return message;
  }
  const attachments: MessageAttachment[] = [];
  let content = message.content;
  for (const item of message.attachments) {
    if (item.kind !== "image" || !item.dataUrl?.trimStart().startsWith("[")) {
      attachments.push(item);
      continue;
    }
    const dataUrl = await referenceImage(item.dataUrl.trim());
    if (dataUrl) {
      attachments.push({ ...item, dataUrl, mime: mimeOf(dataUrl, item.mime) });
    } else {
      content = content.replace("【" + item.name + "】图片（已作为参考图附上）", "【" + item.name + "】图片（参考图无法读取）");
    }
  }
  return { ...message, content, attachments };
}

/** 把画布上选中的节点整理成一段说明和参考图，随消息一起发给智能体。 */
async function readSelection(nodes: Node[]): Promise<SelectionContext> {
  const lines: string[] = [];
  const attachments: MessageAttachment[] = [];
  const sourceIds: string[] = [];
  for (const node of nodes.filter((item) => item.selected)) {
    const data = node.data as Record<string, unknown>;
    const name = textOf(data.name) || "节点";
    const result = textOf(data.result);
    const prompt = textOf(data.prompt);
    const media = node.type === "videoNode" || data.uploadedFileType === "video"
      ? "video"
      : node.type === "imageNode" || data.uploadedFileType === "image"
        ? "image"
        : node.type === "textNode"
          ? "text"
          : null;
    if (!media) continue;
    sourceIds.push(node.id);
    if (media === "text") {
      const text = result || prompt;
      if (text) lines.push(`【${name}】${text}`);
      continue;
    }
    if (media === "video") {
      const url = primaryMediaUrl(result);
      const frame = url ? await videoPosterFrame(url).catch(() => "") : "";
      if (frame) {
        attachments.push({
          id: `${node.id}-frame`,
          kind: "image",
          name: `${name} 画面`,
          mime: "image/jpeg",
          dataUrl: frame,
        });
        lines.push(`【${name}】视频${prompt ? `，提示词：${prompt}` : ""}（已附上当前画面作为参考）`);
      } else {
        lines.push(`【${name}】视频${prompt ? `，提示词：${prompt}` : ""}（没能取出画面，只发送了文字说明）`);
      }
      continue;
    }
    if (!result) {
      if (prompt) lines.push(`【${name}】还没出图的图片节点，提示词：${prompt}`);
      continue;
    }
    const dataUrl = await referenceImage(result);
    if (!dataUrl) {
      lines.push("【" + name + "】图片（参考图无法读取，请重新上传）");
      continue;
    }
    attachments.push({
      id: node.id,
      kind: "image",
      name,
      mime: mimeOf(dataUrl, "image/png"),
      dataUrl,
      remoteUrl: /^https?:\/\//i.test(dataUrl) ? dataUrl : undefined,
    });
    lines.push(`【${name}】图片（已作为参考图附上）${prompt ? `，提示词：${prompt}` : ""}`);
  }
  return { note: lines.join("\n"), attachments, sourceIds };
}

function newId() {
  return crypto.randomUUID();
}

export function useCanvasAgent(host: CanvasAgentHost) {
  const { canvasId, getNodes, getViewport, fitView, dispatchCommand } = host;
  const storageKey = `canvas-agent:${canvasId}`;
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [chatParams, setChatParamsState] = useState<ChatParams>(DEFAULT_CHAT_PARAMS);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const stateRef = useRef<CanvasAgentState>({ messages: [], chatParams: DEFAULT_CHAT_PARAMS });
  const placedRef = useRef(new Set<string>());
  const sourcesRef = useRef(new Map<string, string[]>());
  const placement = useAgentNodePlacement({ getNodes, getViewport, fitView });

  const graph = useGraphEdit(host, placement);
  const graphContext = graph.context;
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [saved, meta] = await Promise.all([
        readSetting(storageKey) as Promise<Partial<CanvasAgentState> | undefined>,
        readWorkspaceMeta(),
        hydrateChannelSettings(),
        hydrateToolSettings(),
        hydrateUserSkills(),
        hydrateMcpServers(),
      ]);
      if (!alive) return;
      const next: CanvasAgentState = {
        messages: (Array.isArray(saved?.messages) ? saved.messages : []).map((message) => {
          if (message.jobStatus !== "processing") return message;
          const kept = keepAgentNarrative(message.content);
          return {
            ...message,
            jobStatus: kept || message.images?.length || message.videos?.length ? ("completed" as const) : ("failed" as const),
            content: kept
              ? `${kept}\n\n页面刷新后这次回复中断了。`
              : "页面刷新后这次回复中断了，请重新发送。",
          };
        }),
        chatParams: clampChatParams(saved?.chatParams || (meta?.chatParams as ChatParams | undefined)),
      };
      next.messages = await Promise.all(next.messages.map(repairReferences));
      if (!alive) return;
      next.messages.forEach((message) => {
        message.images?.forEach((url) => placedRef.current.add(url));
        message.videos?.forEach((url) => placedRef.current.add(url));
      });
      stateRef.current = next;
      setMessages(next.messages);
      setChatParamsState(next.chatParams);
      setReady(true);
      void writeSetting(storageKey, { ...next, messages: next.messages.slice(-HISTORY_LIMIT) });
    })();
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, [storageKey]);

  const commit = useCallback(
    (update: (state: CanvasAgentState) => CanvasAgentState) => {
      const next = update(stateRef.current);
      stateRef.current = next;
      setMessages(next.messages);
      setChatParamsState(next.chatParams);
      void writeSetting(storageKey, { ...next, messages: next.messages.slice(-HISTORY_LIMIT) });
    },
    [storageKey],
  );

  const patchMessage = useCallback(
    (id: string, patch: Partial<ConversationMessage>) =>
      commit((state) => ({
        ...state,
        messages: state.messages.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      })),
    [commit],
  );

  const setChatParams = useCallback(
    (next: ChatParams) => commit((state) => ({ ...state, chatParams: next })),
    [commit],
  );

  const createNode = useCallback(
    (node: Node, sourceIds: string[]) => {
      dispatchCommand(toCreateNodeCommand(canvasId, node, "user"));
      for (const sourceId of sourceIds) {
        dispatchCommand(toCreateEdgeCommand(canvasId, createFlowEdge(sourceId, node.id), "user"));
      }
      placement.revealIfOffscreen(node.position);
    },
    [canvasId, dispatchCommand, placement],
  );

  const placeMedia = useCallback(
    async (messageId: string, kind: "image" | "video", urls: string[] = []) => {
      const fresh = urls.filter((url) => !placedRef.current.has(url));
      fresh.forEach((url) => placedRef.current.add(url));
      for (const url of fresh) {
        const { url: local } = await keepLocally(
          url,
          `agent-${newId()}.${kind === "video" ? "mp4" : "png"}`,
          kind === "video" ? "video/mp4" : "image/png",
        );
        const node = createFlowNode(kind === "video" ? "videoNode" : "imageNode", placement.nextPosition(), {
          data: { status: "completed", result: local },
        });
        createNode(node, sourcesRef.current.get(messageId) || []);
      }
    },
    [createNode, placement],
  );

  const addTextNode = useCallback(
    (messageId: string, note: { name: string; text: string }) => {
      const node = createFlowNode("textNode", placement.nextPosition(), {
        data: { name: note.name, result: note.text, richText: plainTextToRichTextDoc(note.text), status: "idle" },
      });
      createNode(node, sourcesRef.current.get(messageId) || []);
    },
    [createNode, placement],
  );

  /** 把一次流式回复写进消息，同时把新出的图片、视频放上画布。 */
  const applyPatch = useCallback(
    (messageId: string, narrative: string | undefined, patch: AgentStreamPatch, jobStatus: ConversationMessage["jobStatus"]) => {
      patchMessage(messageId, {
        content: narrative === undefined ? patch.content : keepAgentNarrative(narrative, patch.content),
        images: patch.images,
        videos: patch.videos,
        inquiry: patch.inquiry,
        approval: patch.approval,
        jobStatus,
      });
      void placeMedia(messageId, "image", patch.images);
      void placeMedia(messageId, "video", patch.videos);
    },
    [patchMessage, placeMedia],
  );

  const send = useCallback(
    async (text: string, extraAttachments?: MessageAttachment[]) => {
      const content = text.trim();
      const extra = extraAttachments?.length ? extraAttachments : [];
      if ((!content && !extra.length) || busy || abortRef.current || !ready) return;
      const abort = new AbortController();
      abortRef.current = abort;
      setBusy(true);
      try {
        const selection = await readSelection(getNodes());
        if (abort.signal.aborted) return;
        const userContent = selection.note ? `${content}\n\n画布选中节点：\n${selection.note}` : content;
        const attachments = [...selection.attachments, ...extra];
        const prior = stateRef.current.messages;
        const userMessage: ConversationMessage = {
          id: newId(),
          role: "user",
          mode: "agent",
          content: userContent,
          createdAt: Date.now(),
          attachments: attachments.length ? attachments : undefined,
        };
        const assistantId = newId();
        sourcesRef.current.set(assistantId, selection.sourceIds);
        commit((state) => ({
          ...state,
          messages: [
            ...state.messages,
            userMessage,
            { id: assistantId, role: "assistant", mode: "agent", content: "正在思考…", createdAt: Date.now(), jobStatus: "processing" },
          ],
        }));
        const result = await streamAgent(
          prior,
          { content: userContent, attachments: userMessage.attachments },
          stateRef.current.chatParams,
          loadGenerateImageParams(),
          (patch) => applyPatch(assistantId, undefined, patch, "processing"),
          undefined,
          loadGenerateVideoParams(),
          { ...graphContext(assistantId), onText: (note) => addTextNode(assistantId, note) },
          abort.signal,
        );
        applyPatch(
          assistantId,
          undefined,
          result.ok
            ? result
            : {
                ...result,
                content: result.aborted
                  ? keepAgentNarrative(result.content) || "已停止生成"
                  : result.error || result.content,
              },
          result.ok || result.aborted ? "completed" : "failed",
        );
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [graphContext, addTextNode, applyPatch, busy, commit, getNodes, ready],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const answerInquiry = useCallback(
    (messageId: string, answers: Record<string, string>) => {
      const message = stateRef.current.messages.find((item) => item.id === messageId);
      if (!message?.inquiry) return;
      const reply = formatInquiryReply(message.inquiry, answers);
      if (!reply) return;
      patchMessage(messageId, { inquiry: applyInquiryAnswers(message.inquiry, answers) });
      void send(reply);
    },
    [patchMessage, send],
  );

  const cancelInquiry = useCallback(
    (messageId: string) => {
      const message = stateRef.current.messages.find((item) => item.id === messageId);
      if (!message?.inquiry) return;
      patchMessage(messageId, { inquiry: { ...message.inquiry, status: "cancelled" } });
    },
    [patchMessage],
  );

  const respondToApproval = useCallback(
    async (messageId: string, decision: ({ approved: true } & AgentApprovalConfirm) | { approved: false }) => {
      const message = stateRef.current.messages.find((item) => item.id === messageId);
      const pending = message?.approval;
      if (!message || pending?.status !== "pending" || abortRef.current) return;
      const video = pending.toolName === "generate_video";
      const mcp = pending.toolName === "mcp";
      const decided: AgentApproval = {
        ...pending,
        status: decision.approved ? "approved" : "denied",
        resumeMessages: undefined,
      };
      if (!decision.approved) {
        patchMessage(messageId, {
          content:
            keepAgentNarrative(message.content) ||
            (mcp ? "已取消这次工具调用。" : video ? "已取消这次视频。" : "已取消这次生图。"),
          approval: decided,
          jobStatus: "completed",
        });
        return;
      }
      if (!Array.isArray(pending.resumeMessages) || !pending.resumeMessages.length) {
        patchMessage(messageId, { approval: { ...decided, status: "denied" }, content: "确认已过期，请重新描述需求。" });
        return;
      }

      const toolVideo = loadGenerateVideoParams();
      const videoModel = pending.model || toolVideo.model;
      const allowed = specForVideoModel(videoModel).durations;
      const jobs = (decision.jobs.length ? decision.jobs : approvalJobs(pending)).map((job) => ({
        ...job,
        prompt: job.prompt.trim(),
        count: video || mcp ? (1 as const) : clampImageCount(job.count),
        duration: video ? clampVideoDuration(job.duration || decision.duration || toolVideo.duration, allowed) : job.duration,
      }));
      const imageParams = clampImageParams({
        ...loadGenerateImageParams(),
        ratio: decision.ratio as ImageRatio,
        resolution: decision.resolution as ImageResolution,
        quality: decision.quality as ImageQuality,
        count: jobs[0]?.count || 1,
      });
      const videoParams = clampVideoParams(
        {
          ...toolVideo,
          model: videoModel,
          ratio: decision.ratio as VideoRatio,
          resolution: decision.resolution as VideoResolution,
          duration: jobs[0]?.duration || toolVideo.duration,
        },
        { hasImages: Boolean(pending.referenceImages) },
      );
      const narrative = message.content;
      const running = { ...decided, jobs };
      patchMessage(messageId, {
        content: keepAgentNarrative(
          narrative,
          mcp ? "正在调用外部工具…" : video ? "正在生成视频…" : "正在生成图片…",
        ),
        approval: running,
        jobStatus: "processing",
      });
      setBusy(true);
      try {
        const history = stateRef.current.messages.slice(0, stateRef.current.messages.indexOf(message) + 1);
        const abort = new AbortController();
        abortRef.current = abort;
        const result = await streamAgent(
          history,
          { content: "" },
          stateRef.current.chatParams,
          imageParams,
          (patch) => applyPatch(messageId, narrative, { ...patch, approval: patch.approval || running }, "processing"),
          {
            approved: true,
            jobs,
            resumeMessages: pending.resumeMessages,
            toolName: mcp ? "mcp" : video ? "generate_video" : "generate_image",
            duration: video ? videoParams.duration : undefined,
          },
          videoParams,
          { ...graphContext(messageId), onText: (note) => addTextNode(messageId, note) },
          abort.signal,
        );
        applyPatch(
          messageId,
          narrative,
          {
            ...(result.ok
              ? result
              : {
                  ...result,
                  content: result.aborted
                    ? keepAgentNarrative(narrative, result.content) || "已停止生成"
                    : result.error || result.content,
                }),
            approval: result.approval || running,
          },
          result.ok
            ? result.approval?.status === "pending"
              ? "processing"
              : "completed"
            : result.aborted
              ? "completed"
              : "failed",
        );
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [graphContext, addTextNode, applyPatch, patchMessage],
  );

  const clear = useCallback(() => {
    sourcesRef.current.clear();
    commit((state) => ({ ...state, messages: [] }));
  }, [commit]);

  return {
    graph,
    finishEdit: (id: string, result: string) => {
      graph.dismiss();
      patchMessage(id, { content: result });
    },
    ready,
    busy,
    messages,
    chatParams,
    setChatParams,
    send,
    stop,
    answerInquiry,
    cancelInquiry,
    respondToApproval,
    clear,
  };
}
