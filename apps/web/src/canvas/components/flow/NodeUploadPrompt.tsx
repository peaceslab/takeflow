"use client";

import type { DragEvent } from "react";
import { Upload } from "lucide-react";
import { CrescentSpinner } from "@/components/crescent-spinner";

interface NodeUploadPromptProps {
  title: string;
  hint?: string;
  uploading?: boolean;
  uploadingLabel?: string;
  onPick: () => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}

/** 整块区域接收拖拽，只有中间的图标和文字可点击唤起文件选择 */
export function NodeUploadPrompt({
  title,
  hint,
  uploading,
  uploadingLabel,
  onPick,
  onDrop,
}: NodeUploadPromptProps) {
  return (
    <div
      className="absolute inset-0 flex items-center justify-center"
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!uploading) onDrop(event);
      }}
    >
      {uploading ? (
        <div className="flex flex-col items-center gap-2 text-zinc-500">
          <CrescentSpinner size={24} className="text-zinc-300" label={uploadingLabel ?? title} />
          <p className="text-sm">{uploadingLabel ?? title}</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 px-4 text-center">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onPick();
            }}
            className="nodrag group flex cursor-pointer flex-col items-center gap-2 rounded-lg px-3 py-1 text-zinc-400 outline-none transition-colors hover:text-zinc-100 focus-visible:text-zinc-100"
          >
            <Upload className="size-6" strokeWidth={1.5} />
            <span className="text-sm font-medium">{title}</span>
          </button>
          {hint ? <p className="pointer-events-none text-xs text-zinc-600">{hint}</p> : null}
        </div>
      )}
    </div>
  );
}
