"use client";

import { CrescentSpinner } from "@/components/crescent-spinner";
import { cn } from "@canvas/lib/utils";

export type GenerationType = "image" | "video" | "upload" | "audio";

interface GenerationPlaceholderProps {
  type: GenerationType;
  className?: string;
}

const LABEL: Record<GenerationType, string> = {
  image: "正在生成图片",
  video: "正在生成视频",
  audio: "正在生成音频",
  upload: "正在上传",
};

/** 等待生成结果时，在节点中间显示月牙转圈。 */
export function GenerationPlaceholder({ type, className }: GenerationPlaceholderProps) {
  return (
    <div className={cn("relative flex h-full w-full items-center justify-center overflow-hidden bg-black", className)}>
      <CrescentSpinner size={28} label={LABEL[type]} />
    </div>
  );
}
