import {
  clampChatParams,
  DEFAULT_CHAT_PARAMS,
  type ChatParams,
} from "./chat-models";
import {
  listPendingImageTasks,
  listPendingVideoTasks,
  readWorkspaceTables,
  writeWorkspaceChanges,
  type ConversationRow,
  type MessageRow,
  type TaskRow,
  type WorkspaceRows,
  type WorkspaceTable,
} from "./db";
import {
  clampImageParams,
  DEFAULT_IMAGE_PARAMS,
  type ImageGenParams,
} from "./image-models";
import { isAgentStatusText, keepAgentNarrative, normalizeApproval } from "./agent-approval";
import { normalizeInquiry } from "./agent-inquiry";
import { conversationKind } from "./studio";
import type { Conversation, ConversationMessage, CreateMode } from "./types";
import {
  clampVideoParams,
  DEFAULT_VIDEO_PARAMS,
  type VideoGenParams,
} from "./video-models";

const LEGACY_KEY = "takeflow.workspace";

const PENDING_IMAGE_TEXT = [
  "正在提交生图任务…",
  "任务已排队，正在生成…",
  "排队中…",
  "正在生成…",
];

const PENDING_VIDEO_TEXT = [
  "正在提交视频任务…",
  "任务已排队，正在生成视频…",
  "排队中…",
  "正在生成视频…",
];

export type WorkspaceSnapshot = {
  conversations: Conversation[];
  activeId: string | null;
  mode: CreateMode;
  imageParams: ImageGenParams;
  videoParams: VideoGenParams;
  chatParams: ChatParams;
};

export const DEFAULT_WORKSPACE: WorkspaceSnapshot = {
  conversations: [],
  activeId: null,
  mode: "agent",
  imageParams: DEFAULT_IMAGE_PARAMS,
  videoParams: DEFAULT_VIDEO_PARAMS,
  chatParams: DEFAULT_CHAT_PARAMS,
};

type SavedRows = Record<WorkspaceTable, Map<string, string>>;

// Rows as last written to IndexedDB, so each save only touches what changed.
let savedRows: SavedRows | null = null;

function emptySavedRows(): SavedRows {
  return { conversations: new Map(), messages: new Map(), tasks: new Map() };
}

function rememberRows(rows: WorkspaceRows): SavedRows {
  return {
    conversations: new Map(rows.conversations.map((row) => [row.id, JSON.stringify(row)])),
    messages: new Map(rows.messages.map((row) => [row.id, JSON.stringify(row)])),
    tasks: new Map(rows.tasks.map((row) => [row.id, JSON.stringify(row)])),
  };
}

function diffRows<T extends { id: string }>(
  rows: T[],
  previous: Map<string, string> | undefined,
  next: Map<string, string>,
) {
  const put: T[] = [];
  for (const row of rows) {
    const json = JSON.stringify(row);
    next.set(row.id, json);
    if (previous?.get(row.id) !== json) put.push(row);
  }
  const remove = previous ? [...previous.keys()].filter((id) => !next.has(id)) : [];
  return { put, remove };
}

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const item = value as Conversation;
  return (
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    Array.isArray(item.messages)
  );
}

function taskIdForMessage(messageId: string) {
  return `task-${messageId}`;
}

function settleInterruptedAgentMessage(message: ConversationMessage): ConversationMessage {
  if (message.mode !== "agent") return message;
  const interrupted =
    message.jobStatus === "queued" ||
    message.jobStatus === "processing" ||
    (!message.jobStatus && isAgentStatusText(message.content) && !message.images?.length && !message.videos?.length);
  if (!interrupted) return message;
  const kept = keepAgentNarrative(message.content);
  const hasResult = Boolean(kept || message.images?.length || message.videos?.length || message.inquiry || message.approval);
  return {
    ...message,
    jobStatus: hasResult ? "completed" : "failed",
    content: kept
      ? `${kept}\n\n页面刷新后这次回复中断了。`
      : hasResult
        ? message.content
        : "页面刷新后这次回复中断了，请重新发送。",
  };
}

export function extractTables(snapshot: WorkspaceSnapshot) {
  const conversations = snapshot.conversations.map((item) => ({
    id: item.id,
    title: item.title,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    pinnedAt: item.pinnedAt || null,
    archivedAt: item.archivedAt || null,
    kind: conversationKind(item),
  }));

  const messages: MessageRow[] = [];
  const tasks: TaskRow[] = [];

  for (const conversation of snapshot.conversations) {
    for (const message of conversation.messages) {
      messages.push({
        id: message.id,
        conversationId: conversation.id,
        role: message.role,
        mode: message.mode,
        content: message.content,
        createdAt: message.createdAt,
        chatModel: message.chatModel,
        imageSize: message.imageSize,
        imageRatio: message.imageRatio,
        imageModel: message.imageModel,
        imageChannel: message.imageChannel,
        imageResolution: message.imageResolution,
        imageCount: message.imageCount,
        imageActualSize: message.imageActualSize,
        videos: message.videos,
        videoModel: message.videoModel,
        videoChannel: message.videoChannel,
        videoResolution: message.videoResolution,
        videoRatio: message.videoRatio,
        videoDuration: message.videoDuration,
        attachments: message.attachments,
        inquiry: message.inquiry,
        approval: message.approval,
        hidden: message.hidden,
        jobStatus: message.jobStatus,
      });

      const isVideo = message.mode === "video";
      const hasTask = isVideo
        ? Boolean(message.videos?.length) || Boolean(message.taskId) || Boolean(message.jobStatus)
        : Boolean(message.images?.length) ||
          Boolean(message.taskId) ||
          (message.mode === "image" && Boolean(message.jobStatus));
      if (!hasTask) continue;

      const completed = isVideo ? Boolean(message.videos?.length) : Boolean(message.images?.length);
      tasks.push({
        id: taskIdForMessage(message.id),
        conversationId: conversation.id,
        messageId: message.id,
        kind: isVideo ? "video" : "image",
        provider: (isVideo ? message.videoChannel : message.imageChannel) || "manju",
        remoteId: message.taskId,
        status: completed ? "completed" : message.jobStatus || "queued",
        resultUrls: isVideo ? message.videos || [] : message.images || [],
        error: message.jobStatus === "failed" ? message.content : undefined,
        createdAt: message.createdAt,
        updatedAt: conversation.updatedAt,
      });
    }
  }

  return { conversations, messages, tasks };
}

function assembleConversations(
  conversationRows: ConversationRow[],
  messageRows: MessageRow[],
  taskRows: TaskRow[],
): Conversation[] {
  const tasksByMessage = new Map(taskRows.map((task) => [task.messageId, task]));
  const messagesByConversation = new Map<string, ConversationMessage[]>();

  for (const row of messageRows) {
    const task = tasksByMessage.get(row.id);
    const isVideo = row.mode === "video" || task?.kind === "video";
    const images = !isVideo && task?.resultUrls?.length ? task.resultUrls : undefined;
    const videos = isVideo && task?.resultUrls?.length ? task.resultUrls : row.videos;
    const completed = isVideo ? Boolean(videos?.length) : Boolean(images?.length);
    const pendingText = isVideo ? PENDING_VIDEO_TEXT : PENDING_IMAGE_TEXT;
    const content = completed && pendingText.includes(row.content) ? "" : row.content;

    const message: ConversationMessage = {
      id: row.id,
      role: row.role,
      mode: row.mode as ConversationMessage["mode"],
      content,
      createdAt: row.createdAt,
      chatModel: row.chatModel,
      imageSize: row.imageSize,
      imageRatio: row.imageRatio,
      imageModel: row.imageModel,
      imageChannel: row.imageChannel,
      imageResolution: row.imageResolution,
      imageCount: row.imageCount,
      imageActualSize: row.imageActualSize,
      videos,
      videoModel: row.videoModel,
      videoChannel: row.videoChannel,
      videoResolution: row.videoResolution,
      videoRatio: row.videoRatio,
      videoDuration: row.videoDuration,
      attachments: Array.isArray(row.attachments)
        ? (row.attachments as ConversationMessage["attachments"])
        : undefined,
      inquiry: normalizeInquiry(row.inquiry),
      approval: normalizeApproval(row.approval),
      hidden: Boolean(row.hidden),
      images,
      taskId: task?.remoteId,
      jobStatus: completed ? "completed" : task?.status || row.jobStatus,
    };

    const settled = settleInterruptedAgentMessage(message);
    const list = messagesByConversation.get(row.conversationId) || [];
    list.push(settled);
    messagesByConversation.set(row.conversationId, list);
  }

  return conversationRows
    .map((row) => {
      const messages = (messagesByConversation.get(row.id) || []).sort(
        (a, b) => a.createdAt - b.createdAt,
      );
      return {
        id: row.id,
        title: row.title,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        pinnedAt: row.pinnedAt || null,
        archivedAt: row.archivedAt || null,
        kind: conversationKind({ kind: row.kind, messages }),
        messages,
      };
    })
    .sort((a, b) => {
      const pinA = a.pinnedAt || 0;
      const pinB = b.pinnedAt || 0;
      if (pinA !== pinB) return pinB - pinA;
      return b.updatedAt - a.updatedAt;
    });
}

function fromLegacyRaw(raw: string): WorkspaceSnapshot | null {
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
    const conversations = Array.isArray(parsed.conversations)
      ? parsed.conversations.filter(isConversation)
      : [];
    if (conversations.length === 0 && !parsed.activeId && !parsed.imageParams) {
      return null;
    }
    return {
      conversations,
      activeId:
        typeof parsed.activeId === "string" &&
        conversations.some((item) => item.id === parsed.activeId)
          ? parsed.activeId
          : null,
      mode: parsed.mode || DEFAULT_WORKSPACE.mode,
      imageParams: clampImageParams(parsed.imageParams || DEFAULT_IMAGE_PARAMS),
      videoParams: clampVideoParams(
        (parsed as { videoParams?: Partial<VideoGenParams> }).videoParams || DEFAULT_VIDEO_PARAMS,
      ),
      chatParams: clampChatParams(parsed.chatParams || DEFAULT_CHAT_PARAMS),
    };
  } catch {
    return null;
  }
}

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  if (typeof window === "undefined") return DEFAULT_WORKSPACE;

  try {
    const tables = await readWorkspaceTables();
    savedRows = rememberRows(tables);
    if (tables.conversations.length > 0 || tables.meta) {
      const conversations = assembleConversations(
        tables.conversations,
        tables.messages,
        tables.tasks,
      );
      return {
        conversations,
        activeId:
          typeof tables.meta?.activeId === "string" &&
          conversations.some((item) => item.id === tables.meta?.activeId)
            ? tables.meta.activeId
            : null,
        mode: (tables.meta?.mode as CreateMode) || DEFAULT_WORKSPACE.mode,
        imageParams: clampImageParams(
          (tables.meta?.imageParams as Partial<ImageGenParams> | undefined) || DEFAULT_IMAGE_PARAMS,
        ),
        videoParams: clampVideoParams(
          (tables.meta?.videoParams as Partial<VideoGenParams> | undefined) || DEFAULT_VIDEO_PARAMS,
        ),
        chatParams: clampChatParams(
          (tables.meta?.chatParams as Partial<ChatParams> | undefined) || DEFAULT_CHAT_PARAMS,
        ),
      };
    }

    const legacy = window.localStorage.getItem(LEGACY_KEY);
    if (!legacy) return DEFAULT_WORKSPACE;
    const snapshot = fromLegacyRaw(legacy);
    if (!snapshot) return DEFAULT_WORKSPACE;
    await saveWorkspace(snapshot);
    window.localStorage.removeItem(LEGACY_KEY);
    return snapshot;
  } catch {
    return DEFAULT_WORKSPACE;
  }
}

export async function saveWorkspace(snapshot: WorkspaceSnapshot) {
  if (typeof window === "undefined") return;
  const tables = extractTables(snapshot);
  const previous = savedRows;
  const next = emptySavedRows();
  const conversations = diffRows(tables.conversations, previous?.conversations, next.conversations);
  const messages = diffRows(tables.messages, previous?.messages, next.messages);
  const tasks = diffRows(tables.tasks, previous?.tasks, next.tasks);
  savedRows = next;
  try {
    await writeWorkspaceChanges({
      put: {
        conversations: conversations.put,
        messages: messages.put,
        tasks: tasks.put,
      },
      remove: {
        conversations: conversations.remove,
        messages: messages.remove,
        tasks: tasks.remove,
      },
      meta: {
        key: "workspace",
        activeId: snapshot.activeId,
        mode: snapshot.mode,
        imageParams: snapshot.imageParams,
        videoParams: snapshot.videoParams,
        chatParams: snapshot.chatParams,
      },
    });
  } catch (error) {
    // Rewinding makes the next save resend everything changed since the last good write.
    savedRows = previous;
    throw error;
  }
}

export async function pendingImageJobs() {
  return listPendingImageTasks();
}

export async function pendingVideoJobs() {
  return listPendingVideoTasks();
}
