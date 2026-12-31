"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  clampChatParams,
  storedChatModelName,
  DEFAULT_CHAT_PARAMS,
  chatRoute,
  type ChatParams,
} from "./chat-models";
import {
  clampImageCount,
  clampImageParams,
  DEFAULT_IMAGE_PARAMS,
  legacyImageChannel,
  outputSizeFromParams,
  type ImageGenParams,
  type ImageQuality,
  type ImageRatio,
  type ImageResolution,
} from "./image-models";
import { streamAgent, type AgentApprovalResumeInput } from "./agent-chat";
import {
  approvalJobs,
  approvalTotalCount,
  keepAgentNarrative,
  type AgentApproval,
  type AgentApprovalJob,
} from "./agent-approval";
import { applyInquiryAnswers, formatInquiryReply } from "./agent-inquiry";
import { defaultPromptForAttachments } from "./attachments";
import { imageReferences, startImage, startVideo, videoImageSources, waitImage, waitVideo } from "./media-dispatch";
import { catalogModelName, resolveModelTarget, selectionValue, type ModelTarget } from "./model-catalog";
import { loadChannelSettings } from "./settings-store";
import { loadGenerateImageParams, loadGenerateVideoParams } from "./tool-settings";
import { conversationKind, STUDIO_MODE, type ConversationStudio, type StudioKind } from "./studio";
import type { AppView, Conversation, ConversationMessage, CreateMode, MessageAttachment } from "./types";
import {
  clampVideoDuration,
  clampVideoParams,
  DEFAULT_VIDEO_PARAMS,
  displayVideoModelName,
  rulesFor,
  specForVideoModel,
  type VideoDuration,
  type VideoGenParams,
  type VideoRatio,
  type VideoResolution,
} from "./video-models";
import { loadWorkspace, pendingImageJobs, pendingVideoJobs, saveWorkspace } from "./workspace-store";

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function imageTargetOf(message?: ConversationMessage) {
  const model = message?.imageModel || "";
  return resolveModelTarget(
    loadChannelSettings(),
    "image",
    message?.imageChannel || legacyImageChannel(),
    model,
  );
}

function videoTargetOf(model: string, channel?: string) {
  return resolveModelTarget(loadChannelSettings(), "video", channel || "manju", model);
}

function emptyConversation(kind: ConversationStudio = "agent"): Conversation {
  const now = Date.now();
  return {
    id: uid(),
    title: "未命名对话",
    createdAt: now,
    updatedAt: now,
    pinnedAt: null,
    archivedAt: null,
    kind,
    messages: [],
  };
}

function sortConversations(list: Conversation[]) {
  return [...list].sort((a, b) => {
    const pinA = a.pinnedAt || 0;
    const pinB = b.pinnedAt || 0;
    if (pinA !== pinB) return pinB - pinA;
    return b.updatedAt - a.updatedAt;
  });
}

type WorkspaceContextValue = {
  view: AppView;
  setView: (view: AppView) => void;
  studio: StudioKind;
  conversations: Conversation[];
  activeId: string | null;
  activeConversation: Conversation | undefined;
  mode: CreateMode;
  setMode: (mode: CreateMode) => void;
  imageParams: ImageGenParams;
  setImageParams: (patch: Partial<ImageGenParams>) => void;
  videoParams: VideoGenParams;
  setVideoParams: (patch: Partial<VideoGenParams>) => void;
  chatParams: ChatParams;
  setChatParams: (patch: Partial<ChatParams>) => void;
  goHome: () => void;
  openStudio: (kind: StudioKind) => void;
  selectConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => void;
  archiveConversation: (id: string) => void;
  restoreConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  togglePinConversation: (id: string) => void;
  sendMessage: (
    content: string,
    options?: {
      mode?: CreateMode;
      imageParams?: ImageGenParams;
      videoParams?: VideoGenParams;
      attachments?: MessageAttachment[];
      directImage?: boolean;
      directVideo?: boolean;
      inquiryAnswers?: Record<string, string>;
    },
  ) => void;
  regenerateVideo: (messageId: string) => void;
  answerInquiry: (messageId: string, answers: Record<string, string>) => void;
  cancelInquiry: (messageId: string) => void;
  respondToApproval: (
    messageId: string,
    decision: {
      approved: boolean;
      jobs?: AgentApprovalJob[];
      ratio?: string;
      resolution?: string;
      quality?: ImageQuality;
      duration?: VideoDuration;
    },
  ) => void;
  regenerateImage: (messageId: string) => void;
  reportImagePixels: (messageId: string, size: string) => void;
  agentBusy: boolean;
  stopAgent: () => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function applyMessagePatch(
  list: Conversation[],
  conversationId: string,
  messageId: string,
  patch: Partial<ConversationMessage>,
) {
  return list.map((item) =>
    item.id === conversationId
      ? {
          ...item,
          updatedAt: Date.now(),
          messages: item.messages.map((message) => {
            if (message.id !== messageId) return message;
            if (message.images?.length && (patch.jobStatus === "queued" || patch.jobStatus === "processing")) {
              if (patch.images?.length) {
                return {
                  ...message,
                  images: patch.images.length >= message.images.length ? patch.images : message.images,
                  approval: patch.approval || message.approval,
                };
              }
              return message;
            }
            const next = { ...message, ...patch };
            if (message.images?.length && !next.images?.length) {
              next.images = message.images;
            }
            if (message.videos?.length && !next.videos?.length) {
              next.videos = message.videos;
            }
            if (message.inquiry && !next.inquiry) {
              next.inquiry = message.inquiry;
            }
            if (message.approval && !next.approval) {
              next.approval = message.approval;
            }
            return next;
          }),
        }
      : item,
  );
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [view, setView] = useState<AppView>("home");
  const [studio, setStudio] = useState<StudioKind>("agent");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<CreateMode>("agent");
  const [imageParams, setImageParamsState] = useState<ImageGenParams>(DEFAULT_IMAGE_PARAMS);
  const [videoParams, setVideoParamsState] = useState<VideoGenParams>(DEFAULT_VIDEO_PARAMS);
  const [chatParams, setChatParamsState] = useState<ChatParams>(DEFAULT_CHAT_PARAMS);
  const resumedRef = useRef(false);
  const imageParamsRef = useRef(imageParams);
  const videoParamsRef = useRef(videoParams);
  const chatParamsRef = useRef(chatParams);
  const conversationsRef = useRef(conversations);
  const paramsTouchedRef = useRef(false);
  const agentAbortRef = useRef<AbortController | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  useLayoutEffect(() => {
    imageParamsRef.current = imageParams;
    videoParamsRef.current = videoParams;
    chatParamsRef.current = chatParams;
    conversationsRef.current = conversations;
  }, [imageParams, videoParams, chatParams, conversations]);

  const setImageParams = useCallback((patch: Partial<ImageGenParams>) => {
    paramsTouchedRef.current = true;
    setImageParamsState((prev) => clampImageParams({ ...prev, ...patch }));
  }, []);

  const setVideoParams = useCallback((patch: Partial<VideoGenParams>) => {
    paramsTouchedRef.current = true;
    setVideoParamsState((prev) => clampVideoParams({ ...prev, ...patch }));
  }, []);

  const setChatParams = useCallback((patch: Partial<ChatParams>) => {
    paramsTouchedRef.current = true;
    setChatParamsState((prev) => clampChatParams({ ...prev, ...patch }));
  }, []);

  const openStudio = useCallback((kind: StudioKind) => {
    setActiveId(null);
    setStudio(kind);
    setView("home");
    setMode(STUDIO_MODE[kind]);
  }, []);

  const goHome = useCallback(() => openStudio("agent"), [openStudio]);

  const selectConversation = useCallback((id: string) => {
    const item = conversationsRef.current.find((conversation) => conversation.id === id);
    const kind = conversationKind(item);
    setActiveId(id);
    setStudio(kind);
    setMode(kind === "image" ? "image" : kind === "video" ? "video" : "agent");
    setView("chat");
  }, []);

  const patchConversation = useCallback((id: string, patch: Partial<Conversation>) => {
    setConversations((list) =>
      sortConversations(
        list.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      ),
    );
  }, []);

  const renameConversation = useCallback(
    (id: string, title: string) => {
      const next = title.trim();
      if (!next) return;
      patchConversation(id, { title: next, updatedAt: Date.now() });
    },
    [patchConversation],
  );

  const archiveConversation = useCallback(
    (id: string) => {
      patchConversation(id, { archivedAt: Date.now(), pinnedAt: null });
      setActiveId((current) => {
        if (current !== id) return current;
        setStudio("agent");
        setMode("agent");
        setView("home");
        return null;
      });
    },
    [patchConversation],
  );

  const restoreConversation = useCallback(
    (id: string) => {
      patchConversation(id, { archivedAt: null, updatedAt: Date.now() });
    },
    [patchConversation],
  );

  const deleteConversation = useCallback((id: string) => {
    setConversations((list) => list.filter((item) => item.id !== id));
    setActiveId((current) => {
      if (current !== id) return current;
      setStudio("agent");
      setMode("agent");
      setView("home");
      return null;
    });
  }, []);

  const togglePinConversation = useCallback(
    (id: string) => {
      setConversations((list) =>
        sortConversations(
          list.map((item) =>
            item.id === id
              ? { ...item, pinnedAt: item.pinnedAt ? null : Date.now() }
              : item,
          ),
        ),
      );
    },
    [],
  );

  const patchMessage = useCallback(
    (conversationId: string, messageId: string, patch: Partial<ConversationMessage>) => {
      setConversations((list) => applyMessagePatch(list, conversationId, messageId, patch));
    },
    [],
  );

  /** 创作里出的图 / 视频也记进生成历史；历史模块在画布包里，按需加载。 */
  const recordCreateResult = useCallback(
    (conversationId: string, assistantId: string, kind: "image" | "video", urls?: string[]) => {
      if (!urls?.length) return;
      const messages = conversationsRef.current.find((item) => item.id === conversationId)?.messages ?? [];
      const index = messages.findIndex((item) => item.id === assistantId);
      const message = messages[index];
      if (!message) return;
      const prompt =
        messages
          .slice(0, index)
          .reverse()
          .find((item) => item.role === "user")?.content ?? "";
      const model = kind === "image" ? message.imageModel : message.videoModel;
      const channel = kind === "image" ? message.imageChannel : message.videoChannel;
      void import("@canvas/lib/idb/generation-history").then(async (history) => {
        const media = await history.storeGeneratedMedia(kind, urls, `create-${assistantId}`);
        await history.recordGeneration(
          {
            kind,
            prompt,
            provider: model && channel ? selectionValue(channel, model) : undefined,
            modelName: model && channel ? catalogModelName(loadChannelSettings(), channel, model) : model,
            aspectRatio: kind === "image" ? message.imageRatio : message.videoRatio,
            resolution: kind === "image" ? message.imageResolution : message.videoResolution,
            params: {
              source: "create",
              count: kind === "image" ? message.imageCount : undefined,
              duration: kind === "video" ? message.videoDuration : undefined,
            },
          },
          media,
        );
      });
    },
    [],
  );

  const finishImageJob = useCallback(
    async (conversationId: string, assistantId: string, taskId: string, known?: ModelTarget) => {
      const message = conversationsRef.current
        .find((item) => item.id === conversationId)
        ?.messages.find((item) => item.id === assistantId);
      const expectedCount = message?.imageCount ?? 1;
      const resolved = known ? { ok: true as const, target: known } : imageTargetOf(message);
      if (!resolved.ok) {
        patchMessage(conversationId, assistantId, { content: resolved.error, jobStatus: "failed" });
        return { ok: false as const, error: resolved.error };
      }
      const done = await waitImage(
        resolved.target,
        taskId,
        (status) => {
          if (status === "completed" || status === "failed") return;
          patchMessage(conversationId, assistantId, {
            content: status === "queued" ? "排队中…" : "正在生成…",
            jobStatus: "processing",
          });
        },
        expectedCount,
      );

      if (!done.ok || done.status === "failed") {
        const error = done.error || "生图失败";
        patchMessage(conversationId, assistantId, {
          content: error,
          jobStatus: "failed",
        });
        return { ok: false as const, error };
      }

      patchMessage(conversationId, assistantId, {
        content: done.images?.length ? "" : "已完成，但没有返回图片地址",
        images: done.images,
        jobStatus: "completed",
      });
      recordCreateResult(conversationId, assistantId, "image", done.images);
      return { ok: true as const };
    },
    [patchMessage, recordCreateResult],
  );

  const finishVideoJob = useCallback(
    async (conversationId: string, assistantId: string, taskId: string, model?: string, channel?: string) => {
      const message = conversationsRef.current
        .find((item) => item.id === conversationId)
        ?.messages.find((item) => item.id === assistantId);
      const videoModel = model || message?.videoModel || DEFAULT_VIDEO_PARAMS.model;
      const resolved = videoTargetOf(videoModel, channel || message?.videoChannel);
      if (!resolved.ok) {
        patchMessage(conversationId, assistantId, { content: resolved.error, jobStatus: "failed" });
        return { ok: false as const, error: resolved.error };
      }
      const done = await waitVideo(resolved.target, taskId, (status, progress) => {
        if (status === "completed" || status === "failed") return;
        const suffix = progress ? ` ${progress}` : "";
        patchMessage(conversationId, assistantId, {
          content: status === "queued" ? "排队中…" : `正在生成视频…${suffix}`,
          jobStatus: "processing",
        });
      });

      if (!done.ok) {
        const error = done.error || "视频生成失败";
        patchMessage(conversationId, assistantId, {
          content: error,
          jobStatus: "failed",
        });
        return { ok: false as const, error };
      }

      patchMessage(conversationId, assistantId, {
        content: done.videos?.length ? "" : "已完成，但没有返回视频地址",
        videos: done.videos,
        jobStatus: "completed",
      });
      recordCreateResult(conversationId, assistantId, "video", done.videos);
      return { ok: true as const };
    },
    [patchMessage, recordCreateResult],
  );

  const reportImagePixels = useCallback((messageId: string, size: string) => {
    if (!activeId || !size) return;
    setConversations((list) => {
      const current = list
        .find((item) => item.id === activeId)
        ?.messages.find((item) => item.id === messageId);
      if (!current || current.imageActualSize === size) return list;
      return applyMessagePatch(list, activeId, messageId, { imageActualSize: size });
    });
  }, [activeId]);

  const sendMessage = useCallback(
    (content: string, options?: {
      mode?: CreateMode;
      imageParams?: ImageGenParams;
      videoParams?: VideoGenParams;
      attachments?: MessageAttachment[];
      directImage?: boolean;
      directVideo?: boolean;
      inquiryAnswers?: Record<string, string>;
    }) => {
      const attachments = options?.attachments || [];
      const text = content.trim() || (attachments.length ? defaultPromptForAttachments(options?.mode ?? mode) : "");
      if (!text && attachments.length === 0) return;
      if (studio === "voice") return;
      if (agentAbortRef.current) return;

      const isVideo = studio === "video" || Boolean(options?.directVideo) || options?.mode === "video";
      const isImage = !isVideo && (studio === "image" || Boolean(options?.directImage));
      const isAgent = !isImage && !isVideo;
      const nextKind: ConversationStudio = isVideo ? "video" : isImage || options?.mode === "image" ? "image" : "agent";
      const activeMode: CreateMode = isVideo ? "video" : isImage ? "image" : "agent";
      if (options?.imageParams) setImageParams(options.imageParams);
      if (options?.videoParams) setVideoParams(options.videoParams);

      const userMessage: ConversationMessage = {
        id: uid(),
        role: "user",
        mode: activeMode,
        content: text,
        createdAt: Date.now(),
        attachments: attachments.length ? attachments : undefined,
        hidden: Boolean(options?.inquiryAnswers),
      };

      const currentParams = options?.imageParams
        ? clampImageParams(options.imageParams)
        : isAgent
          ? clampImageParams(loadGenerateImageParams())
          : imageParamsRef.current;
      const currentVideo = clampVideoParams(
        options?.videoParams || videoParamsRef.current,
        { hasImages: attachments.some((item) => item.kind === "image") },
      );
      const currentChat = chatParamsRef.current;
      const requestedSize = outputSizeFromParams(currentParams);
      const inThread = view === "chat" && Boolean(activeId);
      const priorMessages = inThread
        ? conversationsRef.current.find((item) => item.id === activeId)?.messages || []
        : [];
      const pendingAsk = [...priorMessages]
        .reverse()
        .find((item) => item.role === "assistant" && item.inquiry?.status === "pending");
      const pendingApproval = [...priorMessages]
        .reverse()
        .find((item) => item.role === "assistant" && item.approval?.status === "pending");
      const resolvedAsk = pendingAsk?.inquiry
        ? applyInquiryAnswers(
            pendingAsk.inquiry,
            options?.inquiryAnswers ||
              Object.fromEntries(
                pendingAsk.inquiry.questions.map((item) => [item.id, item.answer || text]),
              ),
          )
        : undefined;
      const assistantId = uid();
      const assistantMessage: ConversationMessage = {
        id: assistantId,
        role: "assistant",
        mode: activeMode,
        content: isVideo
          ? "正在提交视频任务…"
          : isImage
            ? "正在提交生图任务…"
            : isAgent
              ? "正在思考…"
              : "模型尚未接入。这条消息只用于预览会话流。",
        createdAt: Date.now() + 1,
        jobStatus: isVideo || isImage || isAgent ? "queued" : undefined,
        imageSize: isImage ? requestedSize : undefined,
        imageRatio: isImage ? currentParams.ratio : undefined,
        imageModel: isImage ? currentParams.model : undefined,
        imageChannel: isImage ? currentParams.channel : undefined,
        imageResolution: isImage ? currentParams.resolution : undefined,
        imageCount: isImage ? currentParams.count : undefined,
        videoModel: isVideo ? currentVideo.model : undefined,
        videoChannel: isVideo ? currentVideo.channel : undefined,
        videoResolution: isVideo ? currentVideo.resolution : undefined,
        videoRatio: isVideo ? currentVideo.ratio : undefined,
        videoDuration: isVideo ? currentVideo.duration : undefined,
        chatModel: isAgent ? storedChatModelName(currentChat) : undefined,
      };

      let conversationId = activeId;
      if (!inThread) {
        const next = emptyConversation(nextKind);
        next.title = text.slice(0, 18);
        next.updatedAt = Date.now();
        next.messages = [userMessage, assistantMessage];
        conversationId = next.id;
        setConversations((list) => [next, ...list]);
        setActiveId(next.id);
        setView("chat");
      } else {
        setConversations((list) =>
          list.map((item) => {
            if (item.id !== activeId) return item;
            return {
              ...item,
              title: item.messages.length === 0 ? text.slice(0, 18) : item.title,
              updatedAt: Date.now(),
              messages: [
                ...item.messages.map((message) => {
                  if (pendingAsk && message.id === pendingAsk.id && resolvedAsk) {
                    return { ...message, inquiry: resolvedAsk };
                  }
                  if (pendingApproval && message.id === pendingApproval.id && pendingApproval.approval) {
                    return {
                      ...message,
                      approval: {
                        ...pendingApproval.approval,
                        status: "denied" as const,
                        resumeMessages: undefined,
                      },
                    };
                  }
                  return message;
                }),
                userMessage,
                assistantMessage,
              ],
            };
          }),
        );
      }

      if (!conversationId) return;

      if (isVideo) {
        const resolved = videoTargetOf(currentVideo.model, currentVideo.channel);
        if (!resolved.ok) {
          patchMessage(conversationId, assistantId, { content: resolved.error, jobStatus: "failed" });
          return;
        }
        if (attachments.some((item) => item.kind === "document")) {
          patchMessage(conversationId, assistantId, {
            content: "视频生成不支持文档附件。",
            jobStatus: "failed",
          });
          return;
        }

        void (async () => {
          const images = videoImageSources(attachments);
          const started = await startVideo(resolved.target, text, currentVideo, images,undefined,undefined,attachments);
          if (!started.ok || !started.taskId) {
            patchMessage(conversationId, assistantId, {
              content: started.error || "提交视频任务失败",
              jobStatus: "failed",
            });
            return;
          }
          patchMessage(conversationId, assistantId, {
            content: "任务已排队，正在生成视频…",
            taskId: started.taskId,
            jobStatus: "processing",
          });
          await finishVideoJob(
            conversationId,
            assistantId,
            started.taskId,
            currentVideo.model,
            currentVideo.channel,
          );
        })();
        return;
      }

      const imageTarget = isImage
        ? resolveModelTarget(loadChannelSettings(), "image", currentParams.channel, currentParams.model)
        : null;
      if (imageTarget && !imageTarget.ok) {
        patchMessage(conversationId, assistantId, { content: imageTarget.error, jobStatus: "failed" });
        return;
      }

      if (isAgent) {
        if (chatRoute(currentChat) === "ollama") {
          if (!currentChat.model.trim()) {
            patchMessage(conversationId, assistantId, {
              content: "还没有选择本地 Ollama 模型，请先到设置里测试连接并拉取模型。",
              jobStatus: "failed",
            });
            return;
          }
        } else {
          const resolved = resolveModelTarget(
            loadChannelSettings(),
            "chat",
            currentChat.channel,
            currentChat.model,
          );
          if (!resolved.ok) {
            patchMessage(conversationId, assistantId, { content: resolved.error, jobStatus: "failed" });
            return;
          }
        }

        const abort = new AbortController();
        agentAbortRef.current = abort;
        setAgentBusy(true);
        void (async () => {
          try {
          const result = await streamAgent(
            priorMessages,
            { content: text, attachments },
            currentChat,
            currentParams,
            (patch) => {
              patchMessage(conversationId, assistantId, {
                content: patch.content,
                images: patch.images,
                videos: patch.videos,
                inquiry: patch.inquiry,
                approval: patch.approval,
                jobStatus: patch.approval?.status === "pending" ? "completed" : "processing",
                imageModel: currentParams.model,
                imageChannel: currentParams.channel,
                imageRatio: currentParams.ratio,
                imageResolution: currentParams.resolution,
                imageCount: patch.approval
                  ? approvalTotalCount(approvalJobs(patch.approval))
                  : currentParams.count,
                imageSize: requestedSize,
              });
            },
            undefined,
            loadGenerateVideoParams(),
            undefined,
            abort.signal,
          );
          if (!result.ok) {
            patchMessage(conversationId, assistantId, {
              content: result.aborted
                ? keepAgentNarrative(result.content) || "已停止生成"
                : result.error || result.content || "对话失败",
              images: result.images,
              videos: result.videos,
              inquiry: result.inquiry,
              approval: result.approval,
              jobStatus: result.aborted ? "completed" : "failed",
            });
            return;
          }
          patchMessage(conversationId, assistantId, {
            content: result.content,
            images: result.images,
            videos: result.videos,
            inquiry: result.inquiry,
            approval: result.approval,
            jobStatus: "completed",
            imageCount: result.approval
              ? approvalTotalCount(approvalJobs(result.approval))
              : currentParams.count,
          });
          } finally {
            if (agentAbortRef.current === abort) {
              agentAbortRef.current = null;
              setAgentBusy(false);
            }
          }
        })();
        return;
      }

      void (async () => {
        if (!imageTarget?.ok) return;
        const target = imageTarget.target;
        const runOnce = async () => {
          const references = await imageReferences(target, attachments);
          if (references.some((item) => /^https?:\/\//i.test(item))) {
            let index = 0;
            patchMessage(conversationId, userMessage.id, {
              attachments: attachments.map((item) =>
                item.kind === "image" ? { ...item, remoteUrl: references[index++] } : item,
              ),
            });
          }
          const started = await startImage(target, text, currentParams, references);
          if (started.images?.length && !started.taskId) {
            patchMessage(conversationId, assistantId, {
              content: "",
              images: started.images,
              taskId: started.taskId,
              jobStatus: "completed",
            });
            recordCreateResult(conversationId, assistantId, "image", started.images);
            return { ok: true as const };
          }

          if (!started.ok || !started.taskId) {
            const error =
              started.error ||
              (started.ok
                ? "渠道没有返回图片或任务 ID，请换模型或稍后重试"
                : "提交生图任务失败");
            patchMessage(conversationId, assistantId, {
              content: error,
              jobStatus: "failed",
            });
            return { ok: false as const, error };
          }

          patchMessage(conversationId, assistantId, {
            content: "任务已排队，正在生成…",
            taskId: started.taskId,
            jobStatus: "processing",
          });

          return finishImageJob(conversationId, assistantId, started.taskId, target);
        };

        const first = await runOnce();
        if (first.ok || !("error" in first) || !/panic/i.test(first.error)) return;
        patchMessage(conversationId, assistantId, {
          content: "渠道内部出错，正在用兼容尺寸重试…",
          jobStatus: "processing",
        });
        await runOnce();
      })();
    },
    [activeId, finishImageJob, finishVideoJob, mode, patchMessage, recordCreateResult, setImageParams, setVideoParams, studio, view],
  );

  const regenerateImage = useCallback(
    (messageId: string) => {
      const conversation = conversations.find((item) => item.id === activeId);
      if (!conversation) return;
      const index = conversation.messages.findIndex((item) => item.id === messageId);
      if (index < 0) return;
      const assistant = conversation.messages[index];
      const user = [...conversation.messages.slice(0, index)]
        .reverse()
        .find((item) => item.role === "user");
      if (!user || (!user.content && !user.attachments?.length)) return;
      const baseParams =
        conversationKind(conversation) === "image"
          ? imageParamsRef.current
          : loadGenerateImageParams();
      sendMessage(user.content, {
        mode: conversationKind(conversation) === "image" ? "image" : "agent",
        directImage: true,
        attachments: user.attachments,
        imageParams: clampImageParams({
          ...baseParams,
          model: assistant.imageModel || baseParams.model,
          channel: assistant.imageModel
            ? assistant.imageChannel || legacyImageChannel()
            : baseParams.channel,
          resolution:
            (assistant.imageResolution as ImageResolution) || baseParams.resolution,
          ratio: (assistant.imageRatio as ImageRatio) || baseParams.ratio,
          count: clampImageCount(assistant.imageCount),
        }),
      });
    },
    [activeId, conversations, sendMessage],
  );

  const regenerateVideo = useCallback(
    (messageId: string) => {
      const conversation = conversations.find((item) => item.id === activeId);
      if (!conversation) return;
      const index = conversation.messages.findIndex((item) => item.id === messageId);
      if (index < 0) return;
      const assistant = conversation.messages[index];
      const user = [...conversation.messages.slice(0, index)]
        .reverse()
        .find((item) => item.role === "user");
      if (!user || (!user.content && !user.attachments?.length)) return;
      const hasImages = Boolean(user.attachments?.some((item) => item.kind === "image"));
      sendMessage(user.content, {
        mode: "video",
        directVideo: true,
        attachments: user.attachments,
        videoParams: clampVideoParams(
          {
            ...videoParamsRef.current,
            model: assistant.videoModel,
            channel: assistant.videoModel
              ? assistant.videoChannel || "manju"
              : videoParamsRef.current.channel,
            resolution: assistant.videoResolution as VideoResolution,
            ratio: assistant.videoRatio as VideoRatio,
            duration: assistant.videoDuration as VideoDuration,
          },
          { hasImages },
        ),
      });
    },
    [activeId, conversations, sendMessage],
  );

  const answerInquiry = useCallback(
    (messageId: string, answers: Record<string, string>) => {
      const conversation = conversationsRef.current.find((item) => item.id === activeId);
      const message = conversation?.messages.find((item) => item.id === messageId);
      if (!conversation || !message?.inquiry) return;
      const reply = formatInquiryReply(message.inquiry, answers);
      if (!reply) return;
      sendMessage(reply, { inquiryAnswers: answers });
    },
    [activeId, sendMessage],
  );

  const cancelInquiry = useCallback(
    (messageId: string) => {
      const conversation = conversationsRef.current.find((item) => item.id === activeId);
      const message = conversation?.messages.find((item) => item.id === messageId);
      if (!conversation || !message?.inquiry || message.inquiry.status !== "pending") return;
      const content = /正在发起询问/.test(message.content)
        ? message.inquiry.reason || "已取消这次询问。"
        : message.content;
      patchMessage(conversation.id, messageId, {
        content,
        inquiry: { ...message.inquiry, status: "cancelled" },
      });
    },
    [activeId, patchMessage],
  );

  const respondToApproval = useCallback(
    (
      messageId: string,
      decision: {
        approved: boolean;
        jobs?: AgentApprovalJob[];
        ratio?: string;
        resolution?: string;
        quality?: ImageQuality;
        duration?: VideoDuration;
      },
    ) => {
      if (agentAbortRef.current) return;
      const conversation = conversationsRef.current.find((item) => item.id === activeId);
      const message = conversation?.messages.find((item) => item.id === messageId);
      if (!conversation || !message?.approval || message.approval.status !== "pending") return;
      const pending = message.approval;
      const resumeMessages = pending.resumeMessages;
      if (!Array.isArray(resumeMessages) || resumeMessages.length === 0) {
        patchMessage(conversation.id, messageId, {
          content: keepAgentNarrative(
            message.content,
            pending.toolName === "mcp"
              ? "工具确认已过期，请重新描述需求。"
              : pending.toolName === "generate_video"
                ? "视频确认已过期，请重新描述需求。"
                : "生图确认已过期，请重新描述需求。",
          ),
          approval: { ...pending, status: "denied", resumeMessages: undefined },
          jobStatus: "failed",
        });
        return;
      }

      if (pending.toolName === "mcp") {
        const currentChat = chatParamsRef.current;
        const jobs = approvalJobs(pending).map((job) => ({ ...job, prompt: job.prompt.trim(), count: 1 as const }));
        const decided: AgentApproval = {
          ...pending,
          status: decision.approved ? "approved" : "denied",
          jobs,
          prompt: jobs[0]?.prompt || pending.prompt,
          count: 1,
          resumeMessages: undefined,
        };
        const narrative = message.content;
        if (!decision.approved) {
          patchMessage(conversation.id, messageId, {
            content: keepAgentNarrative(narrative) || "已取消这次工具调用。",
            approval: decided,
            jobStatus: "completed",
          });
          return;
        }
        patchMessage(conversation.id, messageId, {
          content: keepAgentNarrative(narrative, "正在调用外部工具…"),
          approval: decided,
          jobStatus: "processing",
        });
        const abort = new AbortController();
        agentAbortRef.current = abort;
        setAgentBusy(true);
        void (async () => {
          try {
          const result = await streamAgent(
            conversation.messages,
            { content: "" },
            currentChat,
            loadGenerateImageParams(),
            (patch) => {
              patchMessage(conversation.id, messageId, {
                content: keepAgentNarrative(narrative, patch.content),
                images: patch.images,
                videos: patch.videos,
                inquiry: patch.inquiry,
                approval: patch.approval || decided,
                jobStatus: "processing",
              });
            },
            {
              approved: true,
              jobs,
              resumeMessages,
              toolName: "mcp",
            },
            undefined,
            undefined,
            abort.signal,
          );
          if (!result.ok) {
            patchMessage(conversation.id, messageId, {
              content: result.aborted
                ? keepAgentNarrative(narrative, result.content) || "已停止生成"
                : keepAgentNarrative(narrative, result.error || result.content || "工具调用失败"),
              images: result.images,
              videos: result.videos,
              inquiry: result.inquiry,
              approval: result.approval || decided,
              jobStatus: result.aborted ? "completed" : "failed",
            });
            return;
          }
          patchMessage(conversation.id, messageId, {
            content: keepAgentNarrative(narrative, result.content),
            images: result.images,
            videos: result.videos,
            inquiry: result.inquiry,
            approval: result.approval || decided,
            jobStatus: result.approval?.status === "pending" ? "processing" : "completed",
          });
          } finally {
            if (agentAbortRef.current === abort) {
              agentAbortRef.current = null;
              setAgentBusy(false);
            }
          }
        })();
        return;
      }

      if (pending.toolName === "generate_video") {
        const currentChat = chatParamsRef.current;
        const pendingJobs = approvalJobs(pending);
        const toolVideo = loadGenerateVideoParams();
        const modelId = pending.model || toolVideo.model;
        const allowedDurations = rulesFor(specForVideoModel(modelId,message.videoChannel || toolVideo.channel),decision.resolution || pending.resolution || toolVideo.resolution).durations;
        const jobs = (decision.jobs?.length ? decision.jobs : pendingJobs).map((job) => ({
          ...job,
          prompt: job.prompt.trim(),
          count: 1 as const,
          duration: clampVideoDuration(
            job.duration || decision.duration || pending.duration || toolVideo.duration,
            allowedDurations,
          ),
        }));
        const currentVideo = clampVideoParams(
          {
            model: modelId,
            channel: message.videoChannel || toolVideo.channel,
            resolution: (decision.resolution as VideoResolution) || (pending.resolution as VideoResolution),
            ratio: (decision.ratio as VideoRatio) || (pending.ratio as VideoRatio),
            duration: clampVideoDuration(
              jobs[0]?.duration || decision.duration || pending.duration || toolVideo.duration,
              allowedDurations,
            ),
          },
          { hasImages: Boolean(pending.referenceImages) },
        );
        const decided: AgentApproval = {
          ...pending,
          status: decision.approved ? "approved" : "denied",
          approvalId: jobs[0]?.approvalId || pending.approvalId,
          toolCallId: jobs[0]?.toolCallId || pending.toolCallId,
          prompt: jobs[0]?.prompt || pending.prompt,
          count: 1,
          jobs,
          model: currentVideo.model,
          modelName: displayVideoModelName(currentVideo.model),
          ratio: currentVideo.ratio,
          resolution: currentVideo.resolution,
          duration: currentVideo.duration,
          quality: undefined,
          resumeMessages: undefined,
        };
        const narrative = message.content;
        if (!decision.approved) {
          patchMessage(conversation.id, messageId, {
            content: keepAgentNarrative(narrative) || "已取消这次视频。",
            approval: decided,
            jobStatus: "completed",
            videoModel: currentVideo.model,
            videoChannel: currentVideo.channel,
            videoRatio: currentVideo.ratio,
            videoResolution: currentVideo.resolution,
            videoDuration: currentVideo.duration,
          });
          return;
        }
        patchMessage(conversation.id, messageId, {
          content: keepAgentNarrative(narrative, jobs.length > 1 ? `正在生成 ${jobs.length} 条视频…` : "正在生成视频…"),
          approval: decided,
          jobStatus: "processing",
          videoModel: currentVideo.model,
          videoChannel: currentVideo.channel,
          videoRatio: currentVideo.ratio,
          videoResolution: currentVideo.resolution,
          videoDuration: currentVideo.duration,
        });
        const abort = new AbortController();
        agentAbortRef.current = abort;
        setAgentBusy(true);
        void (async () => {
          try {
          const result = await streamAgent(
            conversation.messages,
            { content: "" },
            currentChat,
            loadGenerateImageParams(),
            (patch) => {
              patchMessage(conversation.id, messageId, {
                content: keepAgentNarrative(narrative, patch.content),
                images: patch.images,
                videos: patch.videos,
                inquiry: patch.inquiry,
                approval: patch.approval || decided,
                jobStatus: "processing",
              });
            },
            {
              approved: true,
              jobs,
              resumeMessages,
              toolName: "generate_video",
              duration: currentVideo.duration,
            },
            currentVideo,
            undefined,
            abort.signal,
          );
          if (!result.ok) {
            patchMessage(conversation.id, messageId, {
              content: result.aborted
                ? keepAgentNarrative(narrative, result.content) || "已停止生成"
                : keepAgentNarrative(narrative, result.error || result.content || "视频确认失败"),
              videos: result.videos,
              inquiry: result.inquiry,
              approval: result.approval || decided,
              jobStatus: result.aborted ? "completed" : "failed",
            });
            return;
          }
          patchMessage(conversation.id, messageId, {
            content: keepAgentNarrative(narrative, result.content),
            videos: result.videos,
            inquiry: result.inquiry,
            approval: result.approval || decided,
            jobStatus: result.approval?.status === "pending" ? "processing" : "completed",
          });
          } finally {
            if (agentAbortRef.current === abort) {
              agentAbortRef.current = null;
              setAgentBusy(false);
            }
          }
        })();
        return;
      }

      const toolParams = loadGenerateImageParams();
      const currentChat = chatParamsRef.current;
      const pendingJobs = approvalJobs(pending);
      const jobs = (decision.jobs?.length ? decision.jobs : pendingJobs).map((job) => ({
        ...job,
        prompt: job.prompt.trim(),
        count: clampImageCount(job.count),
      }));
      const currentParams = clampImageParams({
        ...toolParams,
        model: message.imageModel || toolParams.model,
        channel: message.imageModel
          ? message.imageChannel || legacyImageChannel()
          : toolParams.channel,
        resolution:
          (decision.resolution as ImageResolution) ||
          (message.imageResolution as ImageResolution) ||
          toolParams.resolution,
        ratio: (decision.ratio as ImageRatio) || (message.imageRatio as ImageRatio) || toolParams.ratio,
        quality: decision.quality || toolParams.quality,
        count: jobs[0]?.count || toolParams.count,
      });
      const decided: AgentApproval = {
        ...pending,
        status: decision.approved ? "approved" : "denied",
        approvalId: jobs[0]?.approvalId || pending.approvalId,
        toolCallId: jobs[0]?.toolCallId || pending.toolCallId,
        prompt: jobs[0]?.prompt || pending.prompt,
        count: jobs[0]?.count || pending.count,
        jobs,
        ratio: currentParams.ratio,
        resolution: currentParams.resolution,
        quality: currentParams.quality,
        resumeMessages: undefined,
      };
      const resume: AgentApprovalResumeInput = {
        approved: decision.approved,
        jobs,
        resumeMessages,
      };

      const narrative = message.content;
      if (!decision.approved) {
        patchMessage(conversation.id, messageId, {
          content: keepAgentNarrative(narrative) || "已取消这次生图。",
          approval: decided,
          jobStatus: "completed",
          imageCount: approvalTotalCount(jobs),
          imageRatio: currentParams.ratio,
          imageResolution: currentParams.resolution,
        });
        return;
      }
      patchMessage(conversation.id, messageId, {
        content: keepAgentNarrative(narrative, jobs.length > 1 ? `正在生成 ${jobs.length} 张图片…` : "正在生成图片…"),
        approval: decided,
        jobStatus: "processing",
        imageCount: approvalTotalCount(jobs),
        imageRatio: currentParams.ratio,
        imageResolution: currentParams.resolution,
      });

      const abort = new AbortController();
      agentAbortRef.current = abort;
      setAgentBusy(true);
      void (async () => {
        try {
        const result = await streamAgent(
          conversation.messages,
          { content: "" },
          currentChat,
          currentParams,
          (patch) => {
            patchMessage(conversation.id, messageId, {
              content: keepAgentNarrative(narrative, patch.content),
              images: patch.images,
              inquiry: patch.inquiry,
              approval: patch.approval || decided,
              jobStatus: "processing",
              imageCount: approvalTotalCount(jobs),
            });
          },
          resume,
          undefined,
          undefined,
          abort.signal,
        );
        if (!result.ok) {
          patchMessage(conversation.id, messageId, {
            content: result.aborted
              ? keepAgentNarrative(narrative, result.content) || "已停止生成"
              : keepAgentNarrative(narrative, result.error || result.content || "生图确认失败"),
            images: result.images,
            inquiry: result.inquiry,
            approval: result.approval || decided,
            jobStatus: result.aborted ? "completed" : "failed",
          });
          return;
        }
        patchMessage(conversation.id, messageId, {
          content: keepAgentNarrative(narrative, result.content),
          images: result.images,
          inquiry: result.inquiry,
          approval: result.approval || decided,
          jobStatus: result.approval?.status === "pending" ? "processing" : "completed",
          imageCount: approvalTotalCount(jobs),
        });
        } finally {
          if (agentAbortRef.current === abort) {
            agentAbortRef.current = null;
            setAgentBusy(false);
          }
        }
      })();
    },
    [activeId, patchMessage],
  );

  const stopAgent = useCallback(() => {
    agentAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!hydrated || view === "canvas" || view === "settings" || !window.location.search) return;
    window.history.replaceState(null, "", window.location.pathname);
  }, [hydrated, view]);

  useEffect(() => {
    let cancelled = false;
    void loadWorkspace().then((persisted) => {
      if (cancelled) return;
      setConversations(sortConversations(persisted.conversations));
      setActiveId(persisted.activeId);
      setMode(persisted.mode);
      if (!paramsTouchedRef.current) {
        setImageParamsState(clampImageParams(persisted.imageParams || DEFAULT_IMAGE_PARAMS));
        setVideoParamsState(clampVideoParams(persisted.videoParams || DEFAULT_VIDEO_PARAMS));
        setChatParamsState(clampChatParams(persisted.chatParams || DEFAULT_CHAT_PARAMS));
      }
      if (persisted.activeId) {
        const item = persisted.conversations.find((conversation) => conversation.id === persisted.activeId);
        const kind = conversationKind(item);
        setStudio(kind);
        setMode(kind === "image" ? "image" : kind === "video" ? "video" : "agent");
        setView("chat");
      } else if (persisted.mode === "video") {
        setStudio("video");
        setMode("video");
      } else if (persisted.mode === "image") {
        setStudio("image");
        setMode("image");
      } else if (persisted.mode === "audio") {
        setStudio("voice");
        setMode("audio");
      }
      const requestedView = new URLSearchParams(window.location.search).get("view");
      if (requestedView === "canvas") {
        setView("canvas");
      } else if (requestedView === "settings") {
        setView("settings");
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void saveWorkspace({
      conversations,
      activeId,
      mode,
      imageParams,
      videoParams,
      chatParams,
    });
  }, [activeId, chatParams, conversations, hydrated, imageParams, mode, videoParams]);

  useEffect(() => {
    if (!hydrated || resumedRef.current) return;
    resumedRef.current = true;
    void pendingImageJobs().then((jobs) => {
      jobs.forEach((job) => {
        if (!job.remoteId || job.resultUrls.length > 0) return;
        void finishImageJob(job.conversationId, job.messageId, job.remoteId);
      });
    });
    void pendingVideoJobs().then((jobs) => {
      jobs.forEach((job) => {
        if (!job.remoteId || job.resultUrls.length > 0) return;
        void finishVideoJob(job.conversationId, job.messageId, job.remoteId);
      });
    });
  }, [finishImageJob, finishVideoJob, hydrated]);

  const activeConversation = conversations.find((item) => item.id === activeId);

  const value = useMemo(
    () => ({
      view,
      setView,
      studio,
      conversations,
      activeId,
      activeConversation,
      mode,
      setMode,
      imageParams,
      videoParams,
      chatParams,
      setImageParams,
      setVideoParams,
      setChatParams,
      goHome,
      openStudio,
      selectConversation,
      renameConversation,
      archiveConversation,
      restoreConversation,
      deleteConversation,
      togglePinConversation,
      sendMessage,
      answerInquiry,
      cancelInquiry,
      respondToApproval,
      regenerateImage,
      regenerateVideo,
      reportImagePixels,
      agentBusy,
      stopAgent,
    }),
    [
      view,
      studio,
      conversations,
      activeId,
      activeConversation,
      mode,
      imageParams,
      videoParams,
      chatParams,
      setImageParams,
      setVideoParams,
      setChatParams,
      goHome,
      openStudio,
      selectConversation,
      renameConversation,
      archiveConversation,
      restoreConversation,
      deleteConversation,
      togglePinConversation,
      sendMessage,
      answerInquiry,
      cancelInquiry,
      respondToApproval,
      regenerateImage,
      regenerateVideo,
      reportImagePixels,
      agentBusy,
      stopAgent,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace 必须在 WorkspaceProvider 内使用");
  }
  return ctx;
}
