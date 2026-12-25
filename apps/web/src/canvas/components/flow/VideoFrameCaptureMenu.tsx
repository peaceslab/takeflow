"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  TooltipArrow,
} from "@canvas/components/ui/tooltip";
import {
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_ICON_CLASS,
  FLOW_NODE_TOOLBAR_TOOLTIP_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import type { VideoFrameCaptureMode } from "@canvas/lib/flow/videoFrameCapture";
import { cn } from "@canvas/lib/utils";

const OPTIONS: { mode: VideoFrameCaptureMode }[] = [
  { mode: "current" },
  { mode: "first" },
  { mode: "last" },
];

export interface VideoFrameCaptureMenuProps {
  isCapturing?: boolean;
  onSelect: (mode: VideoFrameCaptureMode) => void;
}

export function VideoFrameCaptureMenu({
  isCapturing,
  onSelect,
}: VideoFrameCaptureMenuProps) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={(next) => !isCapturing && setOpen(next)}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  FLOW_NODE_TOOLBAR_BUTTON_BASE,
                  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
                )}
                disabled={isCapturing}
                aria-busy={isCapturing || undefined}
                aria-label={t("capture.label")}
              >
                {isCapturing ? (
                  <Loader2 className={`${FLOW_NODE_TOOLBAR_ICON_CLASS} animate-spin`} />
                ) : (
                  <Camera className={FLOW_NODE_TOOLBAR_ICON_CLASS} />
                )}
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
            <TooltipArrow className="fill-[#1c1c1e]" />
            <p>{t("capture.label")}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={8}
        className="nodrag nopan nowheel prevent-zoom w-44 p-1"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
      >
        {OPTIONS.map((item) => (
          <button
            key={item.mode}
            type="button"
            className="flex w-full items-center rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
            onClick={() => {
              onSelect(item.mode);
              setOpen(false);
            }}
          >
            {item.mode === "current" ? t("capture.current") : item.mode === "first" ? t("capture.first") : t("capture.last")}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
