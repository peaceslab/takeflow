"use client";

import Image from "next/image";
import { useState } from "react";
import { downloadImage } from "@/lib/image-src";
import { IconDownload, IconExpand, IconRefresh } from "./icons";

export function GeneratedImage({
  src,
  maxHeight = 450,
  fill,
  onPixels,
  onRegenerate,
  onOpen,
}: {
  src: string;
  maxHeight?: number;
  fill?: boolean;
  onPixels?: (size: string) => void;
  onRegenerate?: () => void;
  onOpen?: () => void;
}) {
  const [failedSrc, setFailedSrc] = useState("");

  if (src && failedSrc === src) {
    return <p className="text-sm text-rose-300">图片加载失败，链接可能已过期，请稍后重试或重新生成。</p>;
  }

  if (!src) {
    return (
      <div
        className={`animate-pulse rounded-2xl bg-white/5 ${fill ? "w-full" : ""}`}
        style={{ height: Math.min(maxHeight, 220) }}
      />
    );
  }

  return (
    <div className={`group relative ${fill ? "min-w-0 flex-1" : "inline-block max-w-full"}`}>
      <Image unoptimized width={0} height={0} loading="eager"
        src={src}
        alt="生成图片"
        onError={() => setFailedSrc(src)}
        className={`cursor-zoom-in rounded-2xl object-contain ${
          fill ? "h-auto w-full" : "h-auto w-auto max-w-full"
        }`}
        style={{ maxHeight }}
        onClick={onOpen}
        onLoad={(event) => {
          const image = event.currentTarget;
          if (image.naturalWidth && image.naturalHeight) {
            onPixels?.(`${image.naturalWidth}x${image.naturalHeight}`);
          }
        }}
      />
      <div className="pointer-events-none absolute right-2 top-2 flex gap-1.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
        {onOpen ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
            className="grid size-8 place-items-center rounded-full bg-black/55 text-zinc-100 backdrop-blur-sm hover:bg-black/75"
            aria-label="全屏查看"
          >
            <IconExpand />
          </button>
        ) : null}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            downloadImage(src);
          }}
          className="grid size-8 place-items-center rounded-full bg-black/55 text-zinc-100 backdrop-blur-sm hover:bg-black/75"
          aria-label="下载图片"
        >
          <IconDownload />
        </button>
        {onRegenerate ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onRegenerate();
            }}
            className="grid size-8 place-items-center rounded-full bg-black/55 text-zinc-100 backdrop-blur-sm hover:bg-black/75"
            aria-label="重新生成"
          >
            <IconRefresh />
          </button>
        ) : null}
      </div>
    </div>
  );
}
