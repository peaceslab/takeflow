"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { FileText, ImageIcon, Film, Music, Box, X } from "lucide-react";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@canvas/components/ui/popover";
import { cn } from "@canvas/lib/utils";
import type { DraftNodeContext } from "@canvas/lib/agent/composer-draft";

function NodeThumb({
  node,
  className,
}: {
  node: DraftNodeContext;
  className?: string;
}) {
  const t = useTranslations("flow");
  const frame = cn(
    "flex size-full items-center justify-center overflow-hidden rounded-md bg-muted",
    className,
  );

  if (node.nodeType === "image") {
    if (node.localPreviewUrl) {
      return (
        <div className={frame}>
          <img
            src={node.localPreviewUrl}
            alt=""
            className="size-full object-cover"
            draggable={false}
          />
        </div>
      );
    }
    return (
      <div className={frame}>
        <ImageIcon className="size-3.5 text-muted-foreground" />
      </div>
    );
  }

  if (node.nodeType === "video") {
    if (node.localPreviewUrl) {
      return (
        <div className={frame}>
          <video
            src={node.localPreviewUrl}
            className="size-full object-cover"
            muted
            playsInline
            preload="metadata"
          />
        </div>
      );
    }
    return (
      <div className={frame}>
        <Film className="size-3.5 text-muted-foreground" />
      </div>
    );
  }

  if (node.nodeType === "audio") {
    return (
      <div className={frame}>
        <Music className="size-3.5 text-muted-foreground" />
      </div>
    );
  }

  if (node.nodeType === "text") {
    const snippet = (node.contentSummary || node.name || "").trim();
    return (
      <div
        className={cn(
          frame,
          "flex-col items-stretch gap-0.5 bg-background p-1 text-left",
        )}
      >
        <FileText className="size-2.5 shrink-0 text-muted-foreground" />
        <span className="line-clamp-2 min-h-0 flex-1 overflow-hidden text-[7px] leading-[1.1] text-muted-foreground">
          {snippet || t("nodeRef.text")}
        </span>
      </div>
    );
  }

  return (
    <div className={frame}>
      <Box className="size-3.5 text-muted-foreground" />
    </div>
  );
}

function NodeHoverPreview({ node }: { node: DraftNodeContext }) {
  const t = useTranslations("flow");
  if (node.nodeType === "image" && node.localPreviewUrl) {
    return (
      <img
        src={node.localPreviewUrl}
        alt=""
        className="max-h-44 w-full rounded-md object-contain"
        draggable={false}
      />
    );
  }

  if (node.nodeType === "video" && node.localPreviewUrl) {
    return (
      <video
        src={node.localPreviewUrl}
        className="max-h-44 w-full rounded-md object-contain"
        muted
        playsInline
        preload="metadata"
        controls
      />
    );
  }

  if (node.nodeType === "text") {
    const snippet = (node.contentSummary || node.name || "").trim();
    return (
      <div className="flex max-h-44 min-h-28 w-full flex-col gap-1.5 overflow-hidden rounded-md bg-muted/60 p-3">
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <p className="line-clamp-8 whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/90">
          {snippet || t("nodeRef.textNode")}
        </p>
      </div>
    );
  }

  // Audio / unknown / media without preview URL — larger icon tile, no text label.
  const Icon =
    node.nodeType === "audio"
      ? Music
      : node.nodeType === "video"
        ? Film
        : node.nodeType === "image"
          ? ImageIcon
          : Box;

  return (
    <div className="flex h-28 w-full items-center justify-center rounded-md bg-muted">
      <Icon className="size-8 text-muted-foreground" />
    </div>
  );
}

function NodePreviewChip({
  node,
  onRemove,
  disabled,
}: {
  node: DraftNodeContext;
  onRemove: (nodeId: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("flow");
  const [previewOpen, setPreviewOpen] = useState(false);
  const label = node.name || node.contentSummary || node.nodeId;

  return (
    <div className="group relative size-9 shrink-0">
      {/* Hover-only preview: PopoverAnchor (not Trigger) avoids click toggle flash. */}
      <Popover open={previewOpen}>
        <PopoverAnchor asChild>
          <div
            role="img"
            aria-label={t("nodeRef.preview", { label })}
            className="size-full cursor-default overflow-hidden rounded-md border border-border/80 select-none"
            onMouseEnter={() => setPreviewOpen(true)}
            onMouseLeave={() => setPreviewOpen(false)}
            onPointerDown={(e) => {
              // Prevent focus / text-selection flash on press (esp. text nodes).
              e.preventDefault();
            }}
          >
            <div className="pointer-events-none size-full">
              <NodeThumb node={node} />
            </div>
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="top"
          align="start"
          className="w-56 border-border/60 p-2 shadow-md"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onMouseEnter={() => setPreviewOpen(true)}
          onMouseLeave={() => setPreviewOpen(false)}
        >
          <div className="pointer-events-none select-none">
            <NodeHoverPreview node={node} />
          </div>
        </PopoverContent>
      </Popover>

      <button
        type="button"
        disabled={disabled}
        aria-label={t("nodeRef.remove", { label })}
        className={cn(
          "absolute -right-1 -top-1 z-10 flex size-4 items-center justify-center rounded-full",
          "bg-black text-white",
          "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100",
          "focus-visible:opacity-100 disabled:pointer-events-none",
        )}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(node.nodeId);
        }}
      >
        <X className="size-2.5" strokeWidth={3} />
      </button>
    </div>
  );
}

/**
 * Top-of-composer strip for selected canvas nodes.
 * Thumbnail chips; hover shows a larger preview (no text-only tooltip).
 */
export function AgentNodeReferenceStrip({
  nodes,
  onRemove,
  disabled,
}: {
  nodes: DraftNodeContext[];
  onRemove: (nodeId: string) => void;
  disabled?: boolean;
}) {
  if (nodes.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 pt-2.5">
      {nodes.map((node) => (
        <NodePreviewChip
          key={node.nodeId}
          node={node}
          onRemove={onRemove}
          disabled={disabled}
        />
      ))}
    </div>
  );
}
