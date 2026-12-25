import type { CreateMode } from "./types";

export type ConversationStudio = "agent" | "image" | "video";
export type StudioKind = ConversationStudio | "voice";

export const STUDIO_MODE: Record<StudioKind, CreateMode> = {
  agent: "agent",
  image: "image",
  video: "video",
  voice: "audio",
};

export function conversationKind(item?: {
  kind?: string | null;
  messages?: Array<{ mode?: string }>;
}): ConversationStudio {
  if (item?.kind === "image") return "image";
  if (item?.kind === "video") return "video";
  if (item?.kind === "agent") return "agent";
  const messages = item?.messages || [];
  if (messages.length > 0 && messages.every((message) => message.mode === "image")) {
    return "image";
  }
  if (messages.length > 0 && messages.every((message) => message.mode === "video")) {
    return "video";
  }
  return "agent";
}
