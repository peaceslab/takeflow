"use client";

import { useTranslations } from "next-intl";

import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Copy,
  FileText,
  Film,
  ImageIcon,
  Music,
  Puzzle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { assistantReplyCopyText } from "@canvas/lib/agent/assistant-reply-copy";
import { isGenerationResultStatus } from "@canvas/lib/agent/chat-timeline";
import {
  parseHistoryAttachments,
  presentUserMessageMedia,
} from "@canvas/lib/agent/message-attachments";
import { getAsset } from "@canvas/lib/api/assets";
import { renderSafeMarkdown } from "@canvas/lib/agent/safe-markdown";
import {
  formatMessageAbsolute,
  formatMessageClock,
  persistedMessageIso,
} from "@canvas/lib/agent/message-time";
import { cn } from "@canvas/lib/utils";
import type { ChatUiMessage } from "@canvas/hooks/agent/useAgentRunStream";
import { agentUserMessageDomId } from "./AgentMessageOutlineRail";
import {
  AskReceiptCard,
  parseAskReceiptStructuredContent,
} from "./AskReceiptCard";
import {
  GenerationBatchConfirmCard,
  parseGenerationBatchConfirmStructuredContent,
} from "./GenerationBatchConfirmCard";
import {
  GenerationBatchProgressCard,
  parseGenerationBatchProgressStructuredContent,
} from "./GenerationBatchProgressCard";

const COPY_ACK_MS = 1600;

async function copyAssistantReply(
  text: string,
  notice: { empty: string; copied: string; failed: string },
): Promise<boolean> {
  const value = text.trim();
  if (!value) {
    toast.error(notice.empty);
    return false;
  }
  try {
    await navigator.clipboard.writeText(value);
    toast.success(notice.copied);
    return true;
  } catch {
    toast.error(notice.failed);
    return false;
  }
}

function AssistantReplyCopyButton({ text }: { text: string }) {
  const t = useTranslations("flow");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPY_ACK_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (copied) {
    return (
      <span
        className="inline-flex size-4 items-center justify-center text-foreground"
        role="status"
        aria-label={t("bubble.copied")}
      >
        <Check className="size-3" aria-hidden />
      </span>
    );
  }

  return (
    <button
      type="button"
      className="inline-flex size-4 items-center justify-center rounded-sm hover:text-foreground"
      aria-label={t("bubble.copyReply")}
      onClick={() => {
        void copyAssistantReply(text, { empty: t("bubble.empty"), copied: t("bubble.copied"), failed: t("bubble.copyFailed") }).then((ok) => {
          if (ok) setCopied(true);
        });
      }}
    >
      <Copy className="size-3" aria-hidden />
    </button>
  );
}

function stableHttpPreview(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  // Blob URLs are revoked after send cleanup — only keep durable URLs.
  if (trimmed.startsWith("blob:")) return undefined;
  return trimmed;
}

function MessageAttachmentThumb({
  attachment,
}: {
  attachment: NonNullable<ChatUiMessage["attachments"]>[number];
}) {
  const durablePreview = stableHttpPreview(attachment.previewUrl);
  const { data: fetchedUrl } = useQuery({
    queryKey: ["agent-message-asset-preview", attachment.assetId],
    queryFn: async () => {
      const asset = await getAsset(attachment.assetId);
      const url = typeof asset.oss_url === "string" ? asset.oss_url.trim() : "";
      return url || null;
    },
    enabled: !durablePreview && Boolean(attachment.assetId),
    staleTime: 5 * 60_000,
  });
  const src = durablePreview ?? fetchedUrl ?? undefined;
  const label = attachment.displayName ?? attachment.mediaType;

  if (attachment.mediaType === "image") {
    return (
      <div
        className="size-14 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted"
        title={label}
      >
        {src ? (
          <img
            src={src}
            alt=""
            className="size-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            <ImageIcon className="size-5 text-muted-foreground" />
          </div>
        )}
      </div>
    );
  }

  if (attachment.mediaType === "video") {
    return (
      <div
        className="relative size-14 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted"
        title={label}
      >
        {src ? (
          <video
            src={src}
            className="size-full object-cover"
            muted
            playsInline
            preload="metadata"
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            <Film className="size-5 text-muted-foreground" />
          </div>
        )}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
          <Film className="size-4 text-white/90" />
        </span>
      </div>
    );
  }

  return (
    <div
      className="flex size-14 shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted"
      title={label}
    >
      <Music className="size-5 text-muted-foreground" />
    </div>
  );
}

function MessageNodeThumb({
  node,
}: {
  node: NonNullable<ChatUiMessage["submittedNodes"]>[number];
}) {
  const t = useTranslations("flow");
  const src = stableHttpPreview(node.previewUrl);
  const label = node.name || node.contentSummary || node.nodeType;

  if (node.nodeType === "image") {
    return (
      <div
        className="size-14 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted"
        title={label}
      >
        {src ? (
          <img
            src={src}
            alt=""
            className="size-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            <ImageIcon className="size-5 text-muted-foreground" />
          </div>
        )}
      </div>
    );
  }

  if (node.nodeType === "video") {
    return (
      <div
        className="relative size-14 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted"
        title={label}
      >
        {src ? (
          <video
            src={src}
            className="size-full object-cover"
            muted
            playsInline
            preload="metadata"
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            <Film className="size-5 text-muted-foreground" />
          </div>
        )}
      </div>
    );
  }

  if (node.nodeType === "text") {
    const snippet = (node.contentSummary || node.name || "").trim();
    return (
      <div
        className="flex size-14 shrink-0 flex-col gap-0.5 overflow-hidden rounded-md border border-border/60 bg-muted/80 p-1.5"
        title={label}
      >
        <FileText className="size-3 shrink-0 text-muted-foreground" />
        <span className="line-clamp-3 min-h-0 flex-1 overflow-hidden text-[8px] leading-[1.15] text-muted-foreground">
          {snippet || t("bubble.text")}
        </span>
      </div>
    );
  }

  return (
    <div
      className="flex size-14 shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted"
      title={label}
    >
      <Music className="size-5 text-muted-foreground" />
    </div>
  );
}

function MessageSkillThumb({
  skill,
}: {
  skill: NonNullable<ChatUiMessage["skillSelection"]>;
}) {
  return (
    <div
      className="flex size-14 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1"
      title={skill.name}
    >
      <Puzzle className="size-5 shrink-0 text-emerald-500" />
      <span className="w-full truncate text-center text-[9px] leading-tight text-emerald-700 dark:text-emerald-300">
        {skill.name}
      </span>
    </div>
  );
}

function MessageResourcePreview({
  resource,
}: {
  resource: NonNullable<ChatUiMessage["resources"]>[number];
}) {
  const t = useTranslations("flow");
  const { data: fetchedUrl } = useQuery({
    queryKey: ["agent-message-resource-preview", resource.assetId],
    queryFn: async () => {
      if (!resource.assetId) return null;
      const asset = await getAsset(resource.assetId);
      const url = typeof asset.oss_url === "string" ? asset.oss_url.trim() : "";
      return url || null;
    },
    enabled: resource.status === "ready" && Boolean(resource.assetId),
    staleTime: 5 * 60_000,
  });

  const isVideo = resource.kind === "video";
  const title =
    resource.status === "failed"
      ? t("bubble.failed")
      : resource.status === "ready"
        ? t("bubble.result")
        : t("bubble.generating");

  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-muted/40">
      <div className="flex items-center gap-2 border-b border-border/50 px-2 py-1.5 text-xs text-muted-foreground">
        {isVideo ? (
          <Film className="size-3.5" />
        ) : (
          <ImageIcon className="size-3.5" />
        )}
        <span>{title}</span>
      </div>
      {resource.status === "ready" && fetchedUrl ? (
        isVideo ? (
          <video
            src={fetchedUrl}
            className="block h-auto max-h-72 w-full"
            controls
            preload="metadata"
          />
        ) : (
          <img
            src={fetchedUrl}
            alt=""
            className="block h-auto max-h-72 w-full"
            draggable={false}
          />
        )
      ) : (
        <div className="flex h-28 items-center justify-center text-xs text-muted-foreground">
          {resource.status === "failed" ? t("bubble.failed") : t("bubble.waiting")}
        </div>
      )}
    </div>
  );
}

function generationStatusKey(
  content: string,
): "artifact.imageReady" | "artifact.videoReady" | "artifact.imageFailed" | "artifact.videoFailed" | null {
  switch (content.trim()) {
    case "图片已生成":
      return "artifact.imageReady";
    case "视频已生成":
      return "artifact.videoReady";
    case "图片生成失败":
      return "artifact.imageFailed";
    case "视频生成失败":
      return "artifact.videoFailed";
    default:
      return null;
  }
}

export function AgentMessageBubble({
  message,
  suppressPendingBatchConfirm = false,
  hideClock = false,
}: {
  message: ChatUiMessage;
  /** Pending confirm is docked over the composer; this bubble keeps the text only. */
  suppressPendingBatchConfirm?: boolean;
  /** Clock is rendered under the following image or video instead. */
  hideClock?: boolean;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const isUser = message.role === "user";
  const structured = message.structuredContent;
  /** History only — never read live Composer / active skill. */
  const rawNodes = message.submittedNodes ?? [];
  // Keep the two attachment shapes in separate calls. A `??` union makes the
  // generic infer only the history row, whose `source` is required.
  const presentedMedia = message.attachments
    ? presentUserMessageMedia({
        nodes: rawNodes,
        attachments: message.attachments,
      })
    : presentUserMessageMedia({
        nodes: rawNodes,
        attachments: parseHistoryAttachments(structured),
      });
  const submittedNodes = presentedMedia.nodes;
  const attachments = presentedMedia.attachments;
  const skillSelection = message.skillSelection ?? null;
  const resources = message.resources ?? [];
  const hasMediaRow =
    (isUser && submittedNodes.length > 0) ||
    attachments.length > 0 ||
    (isUser && Boolean(skillSelection));
  const createdAt = isUser ? null : persistedMessageIso(message);
  const clock = createdAt ? formatMessageClock(createdAt) : "";
  const statusKey = generationStatusKey(message.content);
  const shownContent = statusKey ? tAgent(statusKey) : message.content;
  const replyCopyText =
    isUser || isGenerationResultStatus(message.content)
      ? ""
      : assistantReplyCopyText(message, (key, values) => (values ? t(key, values) : t(key)));

  return (
    <div
      id={isUser ? agentUserMessageDomId(message.id) : undefined}
      data-agent-message-id={message.id}
      data-agent-message-role={message.role}
      className={cn(
        "flex w-full min-w-0 max-w-full scroll-mt-3",
        isUser ? "justify-end" : "justify-start",
      )}
    >
      <div
        className={cn(
          "min-w-0",
          isUser ? "w-fit max-w-[85%]" : "w-full max-w-full",
        )}
      >
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-sm leading-relaxed wrap-break-word",
            isUser
              ? "bg-muted/90 text-foreground"
              : "bg-transparent text-foreground",
          )}
        >
          {hasMediaRow ? (
            <div className="mb-2 flex flex-wrap items-start justify-end gap-1.5">
              {isUser
                ? submittedNodes.map((node) => (
                    <MessageNodeThumb key={node.nodeId} node={node} />
                  ))
                : null}
              {attachments
                .slice()
                .sort((a, b) => a.order - b.order)
                .map((att) => (
                  <MessageAttachmentThumb
                    key={att.attachmentId}
                    attachment={att}
                  />
                ))}
              {isUser && skillSelection ? (
                <MessageSkillThumb skill={skillSelection} />
              ) : null}
            </div>
          ) : null}
          {isUser ? (
            <p className="whitespace-pre-wrap wrap-break-word">
              {message.content}
            </p>
          ) : (
            <div className="flex w-full min-w-0 flex-col gap-2">
              {(() => {
                const receipt = parseAskReceiptStructuredContent(structured);
                const batchConfirm =
                  parseGenerationBatchConfirmStructuredContent(structured);
                const batchProgress =
                  parseGenerationBatchProgressStructuredContent(structured);
                // Structured cards own the bubble — skip plain-text fallback content.
                const dockedPending =
                  suppressPendingBatchConfirm &&
                  batchConfirm?.status === "proposed";
                const hidePlainContent = Boolean(
                  receipt || (batchConfirm && !dockedPending) || batchProgress,
                );
                return (
                  <>
                    {receipt ? <AskReceiptCard receipt={receipt} /> : null}
                    {batchConfirm && !dockedPending ? (
                      <GenerationBatchConfirmCard batch={batchConfirm} />
                    ) : null}
                    {batchProgress ? (
                      <GenerationBatchProgressCard progress={batchProgress} />
                    ) : null}
                    {!hidePlainContent ? renderSafeMarkdown(shownContent) : null}
                  </>
                );
              })()}
              {resources.map((resource) => (
                <MessageResourcePreview
                  key={
                    resource.artifactId ??
                    resource.assetId ??
                    resource.generationTaskId ??
                    resource.role
                  }
                  resource={resource}
                />
              ))}
            </div>
          )}
        </div>
        {clock && createdAt && !hideClock ? (
          <div className="mt-1 flex items-center gap-1 px-1 text-muted-foreground">
            {replyCopyText ? (
              <AssistantReplyCopyButton text={replyCopyText} />
            ) : null}
            <time
              dateTime={createdAt}
              title={formatMessageAbsolute(createdAt)}
              className="text-[11px] tabular-nums"
            >
              {clock}
            </time>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AgentStreamingBubble({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div className="flex w-full min-w-0 max-w-full justify-start">
      <div className="w-full max-w-full rounded-lg bg-muted px-3 py-2 text-sm leading-relaxed wrap-break-word text-foreground">
        <div className="flex w-full min-w-0 flex-col gap-2">
          {renderSafeMarkdown(text)}
        </div>
        <span className="mt-1 inline-block size-1.5 animate-pulse rounded-full bg-foreground/60" />
      </div>
    </div>
  );
}
