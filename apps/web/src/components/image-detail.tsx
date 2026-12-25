"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { downloadImage } from "@/lib/image-src";
import { displayImageModelName } from "@/lib/image-models";
import type { ConversationMessage } from "@/lib/types";
import { formatMessageTime } from "./message-meta";
import {
  IconClose,
  IconDownload,
  IconMinus,
  IconPlusSmall,
  IconRefresh,
} from "./icons";

const MIN_SCALE = 0.25;
const MAX_SCALE = 6;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function Thumb({
  src,
  active,
  onClick,
}: {
  src: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`overflow-hidden rounded-lg border ${
        active ? "border-white/70" : "border-white/10 hover:border-white/25"
      }`}
    >
      <Image unoptimized width={56} height={56} src={src} alt="" className="h-14 w-14 object-cover" />
    </button>
  );
}

export function ImageDetail({
  images,
  index,
  message,
  prompt,
  onClose,
  onIndex,
  onRegenerate,
}: {
  images: string[];
  index: number;
  message: ConversationMessage;
  prompt?: string;
  onClose: () => void;
  onIndex: (index: number) => void;
  onRegenerate?: () => void;
}) {
  const src = images[index] || "";
  const [failedSrc, setFailedSrc] = useState("");
  const failed = Boolean(src) && failedSrc === src;
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  const [viewSrc, setViewSrc] = useState(src);
  if (viewSrc !== src) {
    setViewSrc(src);
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }

  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (event.key === "ArrowRight" && index < images.length - 1) onIndex(index + 1);
    }
    window.addEventListener("keydown", onKey);
    const stage = stageRef.current;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const next = clamp(
        Number((scaleRef.current * (event.deltaY > 0 ? 0.9 : 1.1)).toFixed(2)),
        MIN_SCALE,
        MAX_SCALE,
      );
      setScale(next);
      if (next <= 1) setOffset({ x: 0, y: 0 });
    }
    stage?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
      stage?.removeEventListener("wheel", onWheel);
    };
  }, [images.length, index, onClose, onIndex]);

  function zoomBy(factor: number) {
    setScale((value) => {
      const next = clamp(Number((value * factor).toFixed(2)), MIN_SCALE, MAX_SCALE);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }

  const model = message.imageModel ? displayImageModelName(message.imageModel) : "";
  const size = (message.imageActualSize || message.imageSize || "").replace(/x/i, " × ");

  const view = (
    <div className="fixed inset-0 z-[100] flex bg-black text-zinc-100">
      <div
        ref={stageRef}
        className="relative min-w-0 flex-1 overflow-hidden"
        onPointerDown={(event) => {
          if (scale <= 1) return;
          drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          setOffset({
            x: drag.current.ox + event.clientX - drag.current.x,
            y: drag.current.oy + event.clientY - drag.current.y,
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={() => {
          if (scale === 1) {
            setScale(2);
          } else {
            setScale(1);
            setOffset({ x: 0, y: 0 });
          }
        }}
      >
        <span className="absolute left-5 top-5 z-10 rounded-md bg-black/45 px-2 py-1 text-xs text-zinc-200">
          AI生成
        </span>
        <button
          type="button"
          onClick={onClose}
          className="absolute right-5 top-5 z-10 grid size-9 place-items-center rounded-full bg-white/8 text-zinc-200 hover:bg-white/14"
          aria-label="关闭"
        >
          <IconClose />
        </button>
        <div className="flex h-full items-center justify-center">
          {failed ? (
            <p className="text-sm text-rose-300">图片加载失败</p>
          ) : src ? (
            <Image unoptimized width={0} height={0} loading="eager"
              src={src}
              alt="图片详情"
              onError={() => setFailedSrc(src)}
              draggable={false}
              className="h-auto w-auto max-h-[86vh] max-w-[78%] select-none object-contain"
              style={{
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                cursor: scale > 1 ? "grab" : "zoom-in",
              }}
            />
          ) : (
            <div className="h-64 w-64 animate-pulse rounded-2xl bg-white/5" />
          )}
        </div>
        <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/55 px-2 py-1.5 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => zoomBy(0.85)}
            className="grid size-8 place-items-center rounded-full text-zinc-200 hover:bg-white/10"
            aria-label="缩小"
          >
            <IconMinus />
          </button>
          <button
            type="button"
            onClick={() => {
              setScale(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="min-w-14 px-2 text-center text-xs text-zinc-300"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.2)}
            className="grid size-8 place-items-center rounded-full text-zinc-200 hover:bg-white/10"
            aria-label="放大"
          >
            <IconPlusSmall />
          </button>
        </div>
      </div>

      <aside className="flex w-[320px] shrink-0 flex-col border-l border-white/8 bg-[#111111]">
        {images.length > 1 ? (
          <div className="flex flex-wrap gap-2 border-b border-white/8 px-4 py-4">
            {images.map((item, i) => (
              <Thumb key={item} src={item} active={i === index} onClick={() => onIndex(i)} />
            ))}
          </div>
        ) : null}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
          <div>
            <div className="text-xs text-zinc-500">图片信息</div>
            <div className="mt-2 space-y-1.5 text-sm text-zinc-300">
              {model ? <p>{model}</p> : null}
              <p>
                {[message.imageResolution, message.imageRatio, size].filter(Boolean).join(" · ")}
              </p>
              <p className="text-xs text-zinc-500">{formatMessageTime(message.createdAt)}</p>
            </div>
          </div>
          {prompt ? (
            <div>
              <div className="text-xs text-zinc-500">提示词</div>
              <p className="mt-2 text-sm leading-6 text-zinc-300">{prompt}</p>
            </div>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-white/8 px-4 py-4">
          <button
            type="button"
            onClick={() => src && downloadImage(src)}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/8 text-sm text-zinc-100 hover:bg-white/12"
          >
            <IconDownload />
            下载
          </button>
          {onRegenerate ? (
            <button
              type="button"
              onClick={() => {
                onRegenerate();
                onClose();
              }}
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/8 text-sm text-zinc-100 hover:bg-white/12"
            >
              <IconRefresh />
              重新生成
            </button>
          ) : (
            <div />
          )}
        </div>
      </aside>
    </div>
  );

  return createPortal(view, document.body);
}
