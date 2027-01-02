"use client";

import { useTranslations } from "next-intl";
import { memo, useEffect, useState, useRef, useCallback } from "react";
import { useReactFlow } from "@xyflow/react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { X, Crosshair, ArrowLeftRight } from "lucide-react";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { AudioWaveform } from "@canvas/components/flow/AudioWaveform";
import { cn } from "@canvas/lib/utils";

interface SortableMediaItemProps {
  id: string;
  type: "image" | "video" | "audio";
  url: string;
  index: number;
  sourceNodeId?: string;
  targetNodeId?: string;
  onDelete?: (url: string) => void;
  onSwap?: () => void;
}

function HoverImage({ url }: { url: string }) {
  const [fallbackSrc, setFallbackSrc] = useState<string | null>(null);
  const triedFallbackRef = useRef(false);

  return (
    <img
      src={fallbackSrc ?? url}
      alt=""
      className="w-full max-h-[340px] object-contain block bg-zinc-950"
      draggable={false}
      onError={() => {
        if (triedFallbackRef.current) return;
        triedFallbackRef.current = true;
        void getOssAccessibleUrl(url).then((next) => {
          if (next && next !== url) setFallbackSrc(next);
        });
      }}
    />
  );
}

function HoverVideo({ url }: { url: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fallbackSrc, setFallbackSrc] = useState<string | null>(null);
  const triedFallbackRef = useRef(false);
  const src = fallbackSrc ?? url;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const start = async () => {
      try {
        await video.play();
      } catch {
        video.muted = true;
        try {
          await video.play();
        } catch {
          // 保留原生控件
        }
      }
    };
    void start();
    return () => {
      video.pause();
    };
  }, [src]);

  return (
    <video
      ref={videoRef}
      src={src}
      className="w-full max-h-[340px] object-contain block bg-zinc-950"
      playsInline
      autoPlay
      controls
      loop
      preload="auto"
      onError={() => {
        if (triedFallbackRef.current) return;
        triedFallbackRef.current = true;
        void getOssAccessibleUrl(url).then((next) => {
          if (next && next !== url) setFallbackSrc(next);
        });
      }}
    />
  );
}

function MediaHoverPreviewPortal({
  type,
  url,
  anchorRect,
  sourceNodeId,
  onMouseEnter,
  onMouseLeave,
  onSwap,
}: {
  type: "image" | "video" | "audio";
  url: string;
  anchorRect: DOMRect;
  sourceNodeId?: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onSwap?: () => void;
}) {
  const t = useTranslations("flow");
  const { fitView, getNode } = useReactFlow();
  const POPUP_W = 240;
  const POPUP_GAP = 8;

  const spaceAbove = anchorRect.top;
  const showAbove = spaceAbove > 280;
  const top = showAbove ? anchorRect.top : anchorRect.bottom;

  let left = anchorRect.left;
  if (typeof window !== "undefined") {
    left = Math.max(8, Math.min(left, window.innerWidth - POPUP_W - 8));
  }

  const handleLocate = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!sourceNodeId) return;
    const node = getNode(sourceNodeId);
    if (node) {
      fitView({
        nodes: [{ id: sourceNodeId }],
        padding: 0.3,
        duration: 350,
      });
    }
  };

  const handleSwap = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSwap?.();
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        top,
        left,
        width: POPUP_W,
        zIndex: 99999,
        transform: showAbove ? "translateY(-100%)" : "none",
        paddingTop: showAbove ? 0 : POPUP_GAP,
        paddingBottom: showAbove ? POPUP_GAP : 0,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="nodrag nopan nowheel"
    >
      <div className="relative overflow-hidden rounded-xl border border-white/10 bg-zinc-950 shadow-2xl">
        {type === "image" && <HoverImage url={url} />}
        {type === "video" && <HoverVideo url={url} />}
        {type === "audio" && (
          <div className="relative h-28 w-full bg-zinc-900 p-2 flex items-center justify-center">
            <AudioWaveform src={url} autoPlay barColor="#22d3ee" />
          </div>
        )}

        {/* 悬停大图右下角操作按钮：定位节点 与 替换参考 */}
        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 z-10">
          {sourceNodeId ? (
            <button
              type="button"
              title={t("ops.locatePredecessor")}
              aria-label={t("ops.locatePredecessor")}
              onClick={handleLocate}
              className="size-8 flex items-center justify-center rounded-full bg-zinc-900/85 hover:bg-zinc-800 text-white backdrop-blur-md border border-white/20 transition-colors shadow-md cursor-pointer"
            >
              <Crosshair className="size-4" />
            </button>
          ) : null}
          {onSwap ? (
            <button
              type="button"
              title={t("ops.swapReference")}
              aria-label={t("ops.swapReference")}
              onClick={handleSwap}
              className="size-8 flex items-center justify-center rounded-full bg-zinc-900/85 hover:bg-zinc-800 text-white backdrop-blur-md border border-white/20 transition-colors shadow-md cursor-pointer"
            >
              <ArrowLeftRight className="size-4" />
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SortableMediaItemInner({
  id,
  type,
  url,
  index,
  sourceNodeId,
  onDelete,
  onSwap,
}: SortableMediaItemProps) {
  const t = useTranslations("flow");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const [isHovered, setIsHovered] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const itemRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => clearCloseTimer, []);

  const handleMouseEnter = () => {
    if (isDragging) return;
    clearCloseTimer();
    if (itemRef.current) {
      setAnchorRect(itemRef.current.getBoundingClientRect());
      setIsHovered(true);
    }
  };

  const handleMouseLeave = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
      setAnchorRect(null);
    }, 180);
  };

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
    willChange: transform ? "transform" : "auto",
  };

  const setCombinedRef = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node);
      itemRef.current = node;
    },
    [setNodeRef],
  );

  /** 右上角删除按钮：悬浮时显示黑底白叉徽标 */
  const deleteBtn = onDelete ? (
    <button
      type="button"
      title={t("ops.delete") ?? "删除"}
      aria-label={t("ops.delete") ?? "删除"}
      className="absolute -top-1.5 -right-1.5 z-20 size-5 flex items-center justify-center rounded-full bg-black text-white/90 hover:text-white border border-zinc-700/60 shadow-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onDelete(url);
      }}
    >
      <X className="size-3 stroke-[2.5]" />
    </button>
  ) : null;

  /** 左上角圆形序号徽标 */
  const indexBadge = (
    <div className="absolute top-1 left-1 z-10 size-4.5 rounded-full bg-black/60 backdrop-blur-xs flex items-center justify-center text-[10px] font-medium text-white select-none pointer-events-none">
      {index + 1}
    </div>
  );

  const itemBorderClass = cn(
    "relative size-12 shrink-0 rounded-lg overflow-visible border transition-all duration-150 group cursor-grab active:cursor-grabbing",
    isHovered
      ? "border-[#c4d6f4] ring-1 ring-[#c4d6f4]"
      : "border-border/50 hover:border-[#c4d6f4] hover:ring-1 hover:ring-[#c4d6f4]",
    isDragging && "opacity-60",
  );

  if (type === "image") {
    return (
      <div
        ref={setCombinedRef}
        style={style}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={itemBorderClass}
        {...attributes}
        {...listeners}
      >
        <div className="size-full rounded-lg overflow-hidden relative">
          <Image
            src={url}
            alt={t("ops.upstreamImage", { index: index + 1 })}
            fill
            className="object-cover pointer-events-none"
            unoptimized
          />
        </div>
        {indexBadge}
        {deleteBtn}
        {isHovered && anchorRect && !isDragging ? (
          <MediaHoverPreviewPortal
            type="image"
            url={url}
            anchorRect={anchorRect}
            sourceNodeId={sourceNodeId}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={handleMouseLeave}
            onSwap={onSwap}
          />
        ) : null}
      </div>
    );
  }

  if (type === "audio") {
    const bars = [3, 6, 10, 14, 10, 7, 12, 9, 5, 8, 13, 6, 4];
    return (
      <div
        ref={setCombinedRef}
        style={style}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={itemBorderClass}
        {...attributes}
        {...listeners}
      >
        <div className="size-full rounded-lg overflow-hidden relative bg-zinc-900">
          <svg
            className="absolute inset-0 w-full h-full"
            viewBox="0 0 80 80"
            preserveAspectRatio="none"
          >
            {bars.map((h, i) => {
              const barW = 4;
              const gap = 2;
              const totalW = bars.length * (barW + gap) - gap;
              const startX = (80 - totalW) / 2;
              const x = startX + i * (barW + gap);
              const barH = h * 3;
              const y = (80 - barH) / 2;
              return (
                <rect
                  key={i}
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={2}
                  fill="#22d3ee"
                  fillOpacity={0.8}
                />
              );
            })}
          </svg>
        </div>
        {indexBadge}
        {deleteBtn}
        {isHovered && anchorRect && !isDragging ? (
          <MediaHoverPreviewPortal
            type="audio"
            url={url}
            anchorRect={anchorRect}
            sourceNodeId={sourceNodeId}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={handleMouseLeave}
            onSwap={onSwap}
          />
        ) : null}
      </div>
    );
  }

  // video
  return (
    <div
      ref={setCombinedRef}
      style={style}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={itemBorderClass}
      {...attributes}
      {...listeners}
    >
      <div className="size-full rounded-lg overflow-hidden relative">
        <video
          src={url}
          className="w-full h-full object-cover pointer-events-none"
          muted
          playsInline
          preload="metadata"
        />
        <div className="absolute inset-0 bg-black/40 flex items-center justify-center pointer-events-none">
          <span className="flex size-5 items-center justify-center rounded-full bg-black/60 text-white text-[10px] pl-0.5">
            ▶
          </span>
        </div>
      </div>
      {indexBadge}
      {deleteBtn}
      {isHovered && anchorRect && !isDragging ? (
        <MediaHoverPreviewPortal
          type="video"
          url={url}
          anchorRect={anchorRect}
          sourceNodeId={sourceNodeId}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={handleMouseLeave}
          onSwap={onSwap}
        />
      ) : null}
    </div>
  );
}

export const SortableMediaItem = memo(SortableMediaItemInner);
