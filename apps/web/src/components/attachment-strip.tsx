"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { IconClose, IconPlus } from "./icons";
import { attachmentPreviewSrc, type MessageAttachment } from "@/lib/attachments";

const THUMB = 72;
const PREVIEW_MAX = 320;
const PREVIEW_MIN = 128;

function previewBox(ratio: number) {
  const safe = ratio > 0 ? ratio : 1;
  if (safe >= 1) {
    return { width: PREVIEW_MAX, height: Math.max(PREVIEW_MIN, Math.round(PREVIEW_MAX / safe)) };
  }
  return { width: Math.max(PREVIEW_MIN, Math.round(PREVIEW_MAX * safe)), height: PREVIEW_MAX };
}

export function AttachmentStrip({
  items,
  onAdd,
  onRemove,
}: {
  items: MessageAttachment[];
  onAdd?: () => void;
  onRemove?: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          style={{ width: THUMB, height: THUMB }}
          className="grid shrink-0 place-items-center rounded-xl border border-dashed border-white/15 bg-white/6 text-zinc-300 hover:border-white/25 hover:bg-white/10 hover:text-zinc-100"
          aria-label="添加参考"
        >
          <IconPlus className="size-5" />
        </button>
      ) : null}
      {items.map((item) => (
        <AttachmentThumb key={item.id} item={item} onRemove={onRemove} />
      ))}
    </div>
  );
}

export function AttachmentThumb({
  item,
  onRemove,
}: {
  item: MessageAttachment;
  onRemove?: (id: string) => void;
}) {
  const src = attachmentPreviewSrc(item);
  const thumbRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [ratio, setRatio] = useState(1);

  return (
    <div
      ref={thumbRef}
      className="relative shrink-0 overflow-hidden rounded-xl bg-black/30"
      style={{ width: THUMB, height: THUMB }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {item.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={item.name}
          className="h-full w-full object-cover"
          onLoad={(event) => {
            const img = event.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              setRatio(img.naturalWidth / img.naturalHeight);
            }
          }}
        />
      ) : item.kind === "video" ? (
        <video
          src={src}
          className="h-full w-full object-cover"
          muted
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            if (video.videoWidth && video.videoHeight) {
              setRatio(video.videoWidth / video.videoHeight);
            }
          }}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center px-1 text-center">
          <span className="text-[10px] text-zinc-300">{item.kind === "document" ? "文档" : "音频"}</span>
          <span className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-zinc-500">{item.name}</span>
        </div>
      )}
      {onRemove ? (
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-black/65 text-zinc-100 hover:bg-black/80"
          aria-label={`移除 ${item.name}`}
        >
          <IconClose className="size-3" />
        </button>
      ) : null}
      {hover && (item.kind === "image" || item.kind === "video") ? (
        <HoverPreview anchorRef={thumbRef} src={src} kind={item.kind} ratio={ratio} name={item.name} />
      ) : null}
    </div>
  );
}

function HoverPreview({
  anchorRef,
  src,
  kind,
  ratio,
  name,
}: {
  anchorRef: RefObject<HTMLDivElement | null>;
  src: string;
  kind: "image" | "video";
  ratio: number;
  name: string;
}) {
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const size = previewBox(ratio);
    let left = anchor.left;
    let top = anchor.top - size.height - 10;
    if (top < 12) top = anchor.bottom + 10;
    if (left + size.width > window.innerWidth - 12) {
      left = window.innerWidth - size.width - 12;
    }
    if (left < 12) left = 12;
    setBox({ left, top, width: size.width, height: size.height });
  }, [anchorRef, ratio]);

  useEffect(() => {
    function update() {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const size = previewBox(ratio);
      let left = anchor.left;
      let top = anchor.top - size.height - 10;
      if (top < 12) top = anchor.bottom + 10;
      if (left + size.width > window.innerWidth - 12) {
        left = window.innerWidth - size.width - 12;
      }
      if (left < 12) left = 12;
      setBox({ left, top, width: size.width, height: size.height });
    }
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [anchorRef, ratio]);

  if (!box || typeof document === "undefined") return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
      }}
      className="pointer-events-none z-[90] overflow-hidden rounded-2xl border border-white/12 bg-[#111] shadow-[0_16px_48px_rgba(0,0,0,0.55)]"
    >
      {kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} className="h-full w-full object-contain" />
      ) : (
        <video src={src} className="h-full w-full object-contain" muted autoPlay loop />
      )}
    </div>,
    document.body,
  );
}

export function MessageAttachments({ items }: { items?: MessageAttachment[] }) {
  if (!items?.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {items.map((item) => {
        const src = attachmentPreviewSrc(item);
        if (item.kind === "image") {
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={item.id}
              src={src}
              alt={item.name}
              className="h-24 max-w-[160px] rounded-xl object-cover"
            />
          );
        }
        if (item.kind === "video") {
          return (
            <video
              key={item.id}
              src={src}
              controls
              className="h-32 max-w-[220px] rounded-xl bg-black"
            />
          );
        }
        if (item.kind === "document") {
          return (
            <span
              key={item.id}
              className="inline-flex max-w-[220px] items-center rounded-xl bg-white/8 px-3 py-2 text-xs text-zinc-200"
            >
              <span className="truncate">{item.name}</span>
            </span>
          );
        }
        return <audio key={item.id} src={src} controls className="max-w-full" />;
      })}
    </div>
  );
}
