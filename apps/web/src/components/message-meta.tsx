import { BrandLogo } from "./brand-logo";
import type { ConversationMessage } from "@/lib/types";
import { displayChatModelName } from "@/lib/chat-models";
import { displayImageModelName } from "@/lib/image-models";
import { displayVideoModelName } from "@/lib/video-models";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function formatMessageTime(ts: number) {
  const date = new Date(ts);
  const now = new Date();
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.toDateString() === now.toDateString()) return clock;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${clock}`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${clock}`;
}

function displaySize(size?: string) {
  if (!size) return "";
  return size.replace(/x/i, " × ");
}

export function messageMetaParts(message: ConversationMessage) {
  const parts: string[] = [];
  if (message.mode === "image") {
    if (message.imageModel) parts.push(displayImageModelName(message.imageModel));
    if (message.imageResolution) parts.push(message.imageResolution);
    if (message.imageRatio) parts.push(message.imageRatio);
    const size = displaySize(message.imageActualSize || message.imageSize);
    if (size) parts.push(size);
    if (message.imageCount && message.imageCount > 1) {
      parts.push(`${message.imageCount}张`);
    }
  } else if (message.mode === "video") {
    if (message.videoModel) parts.push(displayVideoModelName(message.videoModel));
    if (message.videoResolution) parts.push(message.videoResolution);
    if (message.videoRatio) parts.push(message.videoRatio);
    if (message.videoDuration) parts.push(`${message.videoDuration}s`);
  } else if (message.mode === "agent") {
    const model = displayChatModelName(message.chatModel);
    if (model) parts.push(model);
  }
  parts.push(formatMessageTime(message.createdAt));
  return parts;
}

export function MessageMeta({ message }: { message: ConversationMessage }) {
  const parts = messageMetaParts(message);
  if (parts.length === 0) return null;
  const brandSource =
    message.mode === "image"
      ? message.imageModel
      : message.mode === "video"
        ? message.videoModel
        : message.chatModel;
  return (
    <p className="mt-2 flex items-center gap-1.5 text-xs text-zinc-500">
      <BrandLogo source={brandSource} className="size-3" />
      <span>{parts.join(" · ")}</span>
    </p>
  );
}
