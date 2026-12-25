"use client";

import { useTranslations } from "next-intl";

import { Pause, Play } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { formatVideoClipDuration } from "@canvas/lib/flow/videoClip";

type VideoClipPreviewControlsProps = {
  playhead: number;
  duration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
};

export function VideoClipPreviewControls({
  playhead,
  duration,
  isPlaying,
  onTogglePlay,
}: VideoClipPreviewControlsProps) {
  const t = useTranslations("flow");
  return (
    <div
      className="pointer-events-auto absolute bottom-3 left-3 z-30 flex items-center gap-2"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="size-8 rounded-full bg-black/55 text-white hover:bg-black/70 hover:text-white"
        onClick={onTogglePlay}
        aria-label={isPlaying ? t("pause") : t("play")}
      >
        {isPlaying ? <Pause /> : <Play />}
      </Button>
      <span className="text-xs tabular-nums text-white drop-shadow-sm">
        {formatVideoClipDuration(playhead)} / {formatVideoClipDuration(duration)}
      </span>
    </div>
  );
}
