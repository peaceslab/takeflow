"use client";

/**
 * 在 Tiptap 编辑器内渲染的 @ 提及 chip（inline 节点视图）
 * 显示：缩略图/波形 + 类型图标 + 序号 + 前置节点名称（无名称时回退到图1、视频1、音频1）
 * 鼠标悬停时弹出预览：图片显示原图，视频开始播放，音频用真实波形并播放
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper } from "@tiptap/react";
import { Image as ImageIcon, Music2, Video } from "lucide-react";
import { AudioWaveform } from "@canvas/components/flow/AudioWaveform";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";

const WAVEFORM_BARS = [3, 6, 10, 14, 10, 7, 12, 9, 5, 8, 13, 6, 4];

/** 与 @ 菜单右侧一致：图1 / 视频2 / 音频1 → #1 / #2 / #1 */
export function atMentionSerialLabel(label: string): string {
  const matched = /(\d+)$/.exec(label);
  return matched ? `#${matched[1]}` : "";
}

function MentionTypeIcon({ type }: { type: string }) {
  const className = "h-3.5 w-3.5 shrink-0";
  if (type === "image") return <ImageIcon className={className} aria-hidden />;
  if (type === "video") return <Video className={className} aria-hidden />;
  if (type === "audio") return <Music2 className={className} aria-hidden />;
  return null;
}

/** 与操作区音频缩略图同款的 SVG 波形，尺寸可通过 size 控制 */
export function AudioWaveformThumb({ size = 16 }: { size?: number }) {
  const barW = size <= 20 ? 1.5 : 4;
  const gap = size <= 20 ? 1 : 2;
  const totalW = WAVEFORM_BARS.length * (barW + gap) - gap;
  const startX = (size - totalW) / 2;

  return (
    <span
      className="inline-flex rounded-sm shrink-0 overflow-hidden bg-zinc-900"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        preserveAspectRatio="none"
      >
        {WAVEFORM_BARS.map((h, i) => {
          const barH = (h / 14) * size * 0.75;
          const x = startX + i * (barW + gap);
          const y = (size - barH) / 2;
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={barW / 2}
              fill="#22d3ee"
              fillOpacity={0.85}
            />
          );
        })}
      </svg>
    </span>
  );
}

function PreviewVideo({ url }: { url: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState(url);
  const triedFallbackRef = useRef(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const start = async () => {
      try {
        await video.play();
      } catch {
        // 悬停不是点击手势时，浏览器会拦截有声自动播放；先静音播画面，控件仍可开声音
        video.muted = true;
        try {
          await video.play();
        } catch {
          // 保留原生控件，让用户点击播放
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
      className="block h-full w-full object-cover"
      playsInline
      autoPlay
      controls
      loop
      preload="auto"
      onError={() => {
        if (triedFallbackRef.current) return;
        triedFallbackRef.current = true;
        void getOssAccessibleUrl(url).then((next) => {
          if (next && next !== src) setSrc(next);
        });
      }}
    />
  );
}

/** 悬浮预览弹窗，通过 Portal 挂到 body，避免被 overflow:hidden 裁剪 */
function ChipPreviewPortal({
  type,
  url,
  label,
  anchorRect,
  onMouseEnter,
  onMouseLeave,
}: {
  type: "image" | "video" | "audio";
  url: string;
  label: string;
  anchorRect: DOMRect;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  const POPUP_W = 180;
  const POPUP_GAP = 8;

  // 优先显示在 chip 上方；若空间不足则显示在下方
  const spaceAbove = anchorRect.top;
  const showAbove = spaceAbove > 180;

  const top = showAbove ? anchorRect.top : anchorRect.bottom;

  // 水平居中对齐 chip，但不超出视口
  let left = anchorRect.left + anchorRect.width / 2 - POPUP_W / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - POPUP_W - 8));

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
    >
      <div className="aspect-video overflow-hidden rounded-lg border border-border bg-popover shadow-xl">
        {type === "image" && url && (
          <img
            src={url}
            alt={label}
            className="h-full w-full object-cover"
            draggable={false}
          />
        )}
        {type === "video" && url && <PreviewVideo url={url} />}
        {type === "audio" && url && (
          <div className="relative h-full w-full bg-zinc-900">
            <AudioWaveform src={url} autoPlay barColor="#22d3ee" />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function MentionChip({ node }: NodeViewProps) {
  const { type, url, label, displayLabel } = node.attrs as {
    type: "image" | "video" | "audio";
    url: string;
    label: string;
    displayLabel?: string;
  };
  const shownLabel = displayLabel?.trim() || label;
  const serial = atMentionSerialLabel(label);

  const wrapperRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => clearCloseTimer, []);

  const handleMouseEnter = () => {
    clearCloseTimer();
    if (wrapperRef.current) {
      setAnchorRect(wrapperRef.current.getBoundingClientRect());
    }
  };

  const handleMouseLeave = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setAnchorRect(null);
    }, 150);
  };

  return (
    <>
      <NodeViewWrapper
        as="span"
        ref={wrapperRef}
        contentEditable={false}
        draggable={false}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="inline-flex items-center gap-1 bg-primary/10 text-primary rounded px-1.5 text-xs mx-0.5 cursor-default select-none"
        style={{
          verticalAlign: "middle",
          position: "relative",
          top: "-2px",
          lineHeight: "20px",
        }}
      >
        {type === "image" && url && (
          <img
            src={url}
            alt=""
            className="h-4 w-4 rounded-sm object-cover shrink-0"
            draggable={false}
          />
        )}
        {type === "video" && url && (
          <video
            src={url}
            className="h-4 w-4 rounded-sm object-cover shrink-0"
            muted
            playsInline
            preload="metadata"
          />
        )}
        {type === "video" && !url && (
          <Video className="h-3 w-3 shrink-0 opacity-80" />
        )}
        {type === "audio" && <AudioWaveformThumb size={16} />}
        <span className="inline-flex shrink-0 items-center gap-1 opacity-70">
          <MentionTypeIcon type={type} />
          {serial ? <span className="tabular-nums">{serial}</span> : null}
        </span>
        <span className="min-w-0 max-w-40 truncate">{shownLabel}</span>
      </NodeViewWrapper>

      {anchorRect && (
        <ChipPreviewPortal
          type={type}
          url={url}
          label={shownLabel}
          anchorRect={anchorRect}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        />
      )}
    </>
  );
}
