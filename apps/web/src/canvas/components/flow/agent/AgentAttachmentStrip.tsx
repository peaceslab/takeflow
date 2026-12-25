"use client";

import { useTranslations } from "next-intl";

import { useMemo, useState, type ReactNode } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Film, Loader2, Music, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import { cn } from "@canvas/lib/utils";
import type { DraftAttachment } from "@canvas/lib/agent/message-attachments";

function truncateChipLabel(label: string, max = 18): string {
  const trimmed = label.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 3)}...`;
}

function attachmentChipLabel(item: DraftAttachment): string {
  const raw = item.displayName ?? item.assetId ?? item.attachmentId;
  return truncateChipLabel(raw);
}

function AttachmentPreviewPopover({
  item,
  previewOpen,
  setPreviewOpen,
  children,
}: {
  item: DraftAttachment;
  previewOpen: boolean;
  setPreviewOpen: (open: boolean) => void;
  children: ReactNode;
}) {
  const t = useTranslations("flow");
  const isFailed = item.uploadStatus === "failed";

  return (
    <Popover open={previewOpen} onOpenChange={setPreviewOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="w-56 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onMouseEnter={() => setPreviewOpen(true)}
        onMouseLeave={() => setPreviewOpen(false)}
      >
        <div className="space-y-1.5">
          <p className="truncate text-xs font-medium">
            {item.displayName ?? item.mediaKind ?? t("attachment.fallback")}
          </p>
          {item.mediaKind === "image" && item.localPreviewUrl ? (
            <img
              src={item.localPreviewUrl}
              alt=""
              className="max-h-40 w-full rounded object-contain"
            />
          ) : null}
          {item.mediaKind === "video" ? (
            <div className="space-y-1">
              {item.localPreviewUrl ? (
                <video
                  src={item.localPreviewUrl}
                  className="max-h-40 w-full rounded object-contain"
                  muted
                  playsInline
                  preload="metadata"
                  controls={false}
                />
              ) : null}
              <p className="text-[11px] text-muted-foreground">
                {t("attachment.videoPreview")}
                {typeof item.durationSeconds === "number"
                  ? ` · ${Math.round(item.durationSeconds)}s`
                  : ""}
              </p>
            </div>
          ) : null}
          {item.mediaKind === "audio" ? (
            <p className="text-[11px] text-muted-foreground">
              {t("attachment.audio")}
              {typeof item.durationSeconds === "number"
                ? ` · ${Math.round(item.durationSeconds)}s`
                : ""}
              {t("attachment.noAutoplay")}
            </p>
          ) : null}
          {isFailed && item.errorMessage ? (
            <p className="text-[11px] text-destructive">{item.errorMessage}</p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function SortableAttachmentPill({
  item,
  onRemove,
  disabled,
}: {
  item: DraftAttachment;
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("flow");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.attachmentId, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const [previewOpen, setPreviewOpen] = useState(false);
  const isFailed = item.uploadStatus === "failed";
  const isUploading =
    item.uploadStatus === "uploading" || item.uploadStatus === "pending";

  const thumb = useMemo(() => {
    if (item.mediaKind === "audio") {
      return (
        <div className="flex size-full items-center justify-center bg-muted">
          <Music className="size-3 text-muted-foreground" />
        </div>
      );
    }
    if (item.mediaKind === "video") {
      if (item.localPreviewUrl) {
        return (
          <video
            src={item.localPreviewUrl}
            className="size-full object-cover"
            muted
            playsInline
            preload="metadata"
          />
        );
      }
      return (
        <div className="flex size-full items-center justify-center bg-muted">
          <Film className="size-3 text-muted-foreground" />
        </div>
      );
    }
    if (item.localPreviewUrl) {
      return (
        <img
          src={item.localPreviewUrl}
          alt={item.displayName ?? t("attachment.fallback")}
          className="size-full object-cover"
          draggable={false}
        />
      );
    }
    return <div className="size-full bg-muted" />;
  }, [item.displayName, item.localPreviewUrl, item.mediaKind, t]);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative inline-flex h-9 max-w-48 shrink-0 touch-none items-center gap-1.5 rounded-md border border-border/80 bg-transparent py-0.5 pl-0.5 pr-2 text-xs",
        isFailed && "border-destructive/60",
        isUploading && "opacity-80",
        isDragging && "z-10 opacity-80",
      )}
      {...attributes}
    >
      <AttachmentPreviewPopover
        item={item}
        previewOpen={previewOpen}
        setPreviewOpen={setPreviewOpen}
      >
        <button
          type="button"
          className={cn(
            "relative size-7 shrink-0 overflow-hidden rounded-sm",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          )}
          onMouseEnter={() => setPreviewOpen(true)}
          onMouseLeave={() => setPreviewOpen(false)}
          onFocus={() => setPreviewOpen(true)}
          onBlur={() => setPreviewOpen(false)}
          aria-label={item.displayName ?? t("attachment.preview")}
        >
          {thumb}
          {isUploading ? (
            <span className="absolute inset-0 flex items-center justify-center bg-background/50">
              <Loader2 className="size-3 animate-spin text-foreground" />
            </span>
          ) : null}
        </button>
      </AttachmentPreviewPopover>

      <span
        className="min-w-0 flex-1 cursor-grab truncate active:cursor-grabbing"
        {...listeners}
      >
        {attachmentChipLabel(item)}
      </span>

      <button
        type="button"
        disabled={disabled}
        aria-label={t("attachment.remove")}
        className={cn(
          "absolute -right-1 -top-1 z-10 flex size-4 items-center justify-center rounded-full",
          "bg-black text-white",
          "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100",
          "focus-visible:opacity-100 disabled:pointer-events-none",
        )}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(item.attachmentId);
        }}
      >
        <X className="size-2.5" strokeWidth={3} />
      </button>
    </div>
  );
}

export function AgentAttachmentStrip({
  attachments,
  onRemove,
  onReorder,
  disabled,
}: {
  attachments: DraftAttachment[];
  onRemove: (attachmentId: string) => void;
  onReorder: (orderedAttachmentIds: string[]) => void;
  disabled?: boolean;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const ids = attachments.map((a) => a.attachmentId);

  if (attachments.length === 0) return null;

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(ids, oldIndex, newIndex));
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 pt-2.5">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
          {attachments.map((item) => (
            <SortableAttachmentPill
              key={item.attachmentId}
              item={item}
              onRemove={onRemove}
              disabled={disabled}
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}
