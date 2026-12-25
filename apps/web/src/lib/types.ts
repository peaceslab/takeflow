export type CreateMode =
  | "agent"
  | "image"
  | "video"
  | "music"
  | "audio"
  | "avatar"
  | "motion";

export type AppView = "home" | "chat" | "canvas" | "assets" | "tools" | "settings";

export type MessageKind = "user" | "assistant";

export type AttachmentKind = "image" | "video" | "audio" | "document";

export type MessageAttachment = {
  id: string;
  kind: AttachmentKind;
  name: string;
  mime: string;
  dataUrl: string;
  remoteUrl?: string;
};

export type ConversationMessage = {
  id: string;
  role: MessageKind;
  mode: CreateMode;
  content: string;
  createdAt: number;
  attachments?: MessageAttachment[];
  images?: string[];
  taskId?: string;
  jobStatus?: "queued" | "processing" | "completed" | "failed";
  imageSize?: string;
  imageRatio?: string;
  imageModel?: string;
  imageChannel?: string;
  imageResolution?: string;
  imageCount?: number;
  imageActualSize?: string;
  videos?: string[];
  videoModel?: string;
  videoChannel?: string;
  videoResolution?: string;
  videoRatio?: string;
  videoDuration?: number;
  chatModel?: string;
  inquiry?: import("./agent-inquiry").AgentInquiry;
  approval?: import("./agent-approval").AgentApproval;
  hidden?: boolean;
};

export type ConversationKind = "agent" | "image" | "video";

export type Conversation = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinnedAt?: number | null;
  archivedAt?: number | null;
  kind?: ConversationKind;
  messages: ConversationMessage[];
};

export type TaskKind = "image" | "video" | "chat";
export type TaskStatus = "queued" | "processing" | "completed" | "failed";

export type GenerationTask = {
  id: string;
  conversationId: string;
  messageId: string;
  kind: TaskKind;
  /** 渠道 id：manju、ark 或自定义渠道。 */
  provider: string;
  remoteId?: string;
  status: TaskStatus;
  resultUrls: string[];
  error?: string;
  createdAt: number;
  updatedAt: number;
};
