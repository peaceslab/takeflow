"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { LayoutGrid, LayoutTemplate, Share2 } from "lucide-react";

import { Button } from "@canvas/components/ui/button";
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
import { FLOW_NODE_TOOLBAR_TOOLTIP_CLASS } from "@canvas/lib/flow/flowNodeToolbarStyles";
import type { GroupLayoutType } from "@canvas/lib/flow/grouping";

const LAYOUT_OPTIONS = [
  { layout: "grid" as const, icon: LayoutGrid, labelKey: "layout.grid" },
  { layout: "horizontal" as const, icon: Share2, labelKey: "layout.horizontal" },
] as const;

type GroupLayoutPickerProps = {
  onSelect: (layout: GroupLayoutType) => void;
  variant?: "ghost" | "secondary";
  size?: "sm" | "default";
  /**
   * 工具栏场景专用：传入后触发器改用原生 button + 该完整样式类，
   * 避免 shadcn 变体的 hover 样式与 Flow 工具栏样式冲突。其他调用不传则保持默认外观。
   */
  triggerClassName?: string;
};

export function GroupLayoutPicker({
  onSelect,
  variant = "ghost",
  size = "sm",
  triggerClassName,
}: GroupLayoutPickerProps) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);

  const triggerContent = triggerClassName ? (
    <LayoutTemplate className="h-4 w-4 shrink-0" strokeWidth={1.75} />
  ) : (
    <>
      <LayoutTemplate className="h-4 w-4 shrink-0" />
      <span className="text-xs">{t("layout.label")}</span>
    </>
  );

  const trigger = triggerClassName ? (
    <button type="button" className={triggerClassName} aria-label={t("layout.label")}>
      {triggerContent}
    </button>
  ) : (
    <Button
      type="button"
      variant={variant}
      size={size}
      className="h-7 gap-1.5 px-2 text-xs"
      aria-label={t("layout.label")}
    >
      {triggerContent}
    </Button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {triggerClassName ? (
        <TooltipProvider delayDuration={200}>
          <Tooltip>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
              {t("layout.label")}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      )}
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={8}
        className="w-40 p-1"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {LAYOUT_OPTIONS.map(({ layout, icon: Icon, labelKey }) => (
          <button
            key={layout}
            type="button"
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
            onClick={() => {
              onSelect(layout);
              setOpen(false);
            }}
          >
            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span>{t(labelKey)}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
};
