"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Ellipsis, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import {
  FLOW_NODE_TOOLBAR_ACTIVE_CLASS,
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_ICON_CLASS,
  FLOW_NODE_TOOLBAR_TOOLTIP_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";
import { cn } from "@canvas/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ComponentType, SVGProps } from "react";

type ToolbarIconComponent =
  | LucideIcon
  | ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

export function NodeToolbarOverflowMenu({
  items,
  getItem,
  loadingItems,
  disabledItems,
  itemHints,
  labelOverrides,
  onItemClick,
}: {
  items: ToolbarItemId[];
  getItem: (id: ToolbarItemId) => {
    icon: ToolbarIconComponent;
    label: string;
  } | null;
  loadingItems: ToolbarItemId[];
  disabledItems: ToolbarItemId[];
  itemHints?: Partial<Record<ToolbarItemId, string>>;
  labelOverrides?: Partial<Record<ToolbarItemId, string>>;
  onItemClick: (id: ToolbarItemId) => void;
}) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);
  const busy = items.some((id) => loadingItems.includes(id));

  if (items.length === 0) return null;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                FLOW_NODE_TOOLBAR_BUTTON_BASE,
                FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
                (open || busy) && FLOW_NODE_TOOLBAR_ACTIVE_CLASS,
              )}
              aria-label={t("toolbar.more")}
              aria-busy={busy || undefined}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            >
              {busy ? (
                <Loader2 className={`${FLOW_NODE_TOOLBAR_ICON_CLASS} animate-spin`} />
              ) : (
                <Ellipsis className={FLOW_NODE_TOOLBAR_ICON_CLASS} strokeWidth={1.75} />
              )}
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
          {t("toolbar.more")}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="bottom"
        align="start"
        sideOffset={8}
        className="nodrag nopan nowheel prevent-zoom min-w-40 border-white/10 bg-[#1c1c1e] p-1 text-white shadow-lg"
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {items.map((id) => {
          const item = getItem(id);
          if (!item) return null;
          const Icon = item.icon;
          const loading = loadingItems.includes(id);
          const disabled = loading || disabledItems.includes(id);
          const hint = itemHints?.[id];
          const label = labelOverrides?.[id] ?? item.label;
          return (
            <DropdownMenuItem
              key={id}
              disabled={disabled}
              className="cursor-pointer gap-2 rounded-lg px-2 py-1.5 text-sm text-white/85 focus:bg-white/10 focus:text-white data-disabled:opacity-40"
              onSelect={() => onItemClick(id)}
            >
              {loading ? (
                <Loader2 className={`${FLOW_NODE_TOOLBAR_ICON_CLASS} animate-spin`} />
              ) : (
                <Icon className={FLOW_NODE_TOOLBAR_ICON_CLASS} strokeWidth={1.75} />
              )}
              <span>{hint ? `${label} · ${hint}` : label}</span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
