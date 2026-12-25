"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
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
} from "@canvas/components/ui/tooltip";
import {
  GROUP_BG_SURFACE_RGBA,
  GROUP_BG_SWATCH_RGB,
  GROUP_BG_TOKENS,
  resolveGroupBgToken,
  type GroupBgToken,
} from "@canvas/lib/flow/groupColors";
import { FLOW_NODE_TOOLBAR_TOOLTIP_CLASS } from "@canvas/lib/flow/flowNodeToolbarStyles";
import { cn } from "@canvas/lib/utils";

interface NodeBackgroundColorPickerProps {
  value?: string | null;
  onChange: (value: GroupBgToken | null) => void;
  triggerClassName: string;
  disabled?: boolean;
  label?: string;
}

export function NodeBackgroundColorPicker({
  value,
  onChange,
  triggerClassName,
  disabled = false,
  label,
}: NodeBackgroundColorPickerProps) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);
  const resolvedLabel = label ?? t("bgColor");
  const bgToken = resolveGroupBgToken(value);

  const handleChange = (nextValue: GroupBgToken | null) => {
    onChange(nextValue);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={triggerClassName}
                aria-label={resolvedLabel}
                disabled={disabled}
                onMouseDown={(event) => {
                  if (disabled) return;
                  event.preventDefault();
                }}
              >
                {bgToken ? (
                  <span
                    className="block size-4 shrink-0 rounded-full border border-white/15"
                    style={{
                      backgroundColor: GROUP_BG_SURFACE_RGBA[bgToken],
                    }}
                  />
                ) : (
                  <span className="block size-4 shrink-0 rounded-full border border-white/15 bg-white" />
                )}
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
            {resolvedLabel}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={8}
        className="nodrag nopan nowheel prevent-zoom w-auto min-w-0 p-2"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
      >
        <div className="flex flex-col gap-2">
          <p className="px-0.5 text-xs text-muted-foreground">{resolvedLabel}</p>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              title={t("bgClear")}
              className="flex shrink-0 items-center justify-center rounded-full p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => handleChange(null)}
            >
              <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white transition-transform duration-150 hover:scale-110">
                <span
                  className="absolute h-px w-4 rotate-45 bg-muted-foreground/80"
                  aria-hidden
                />
              </span>
            </button>
            {GROUP_BG_TOKENS.map((token) => (
              <button
                key={token}
                type="button"
                title={token}
                className="flex shrink-0 items-center justify-center rounded-full p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => handleChange(token)}
              >
                <span
                  className={cn(
                    "block h-6 w-6 shrink-0 rounded-full border border-white/10",
                    "transition-transform duration-150 hover:scale-110",
                  )}
                  style={{
                    backgroundColor: GROUP_BG_SWATCH_RGB[token],
                  }}
                />
              </button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
