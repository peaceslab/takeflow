"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useEffect, useState } from "react";
import { Loader2, ShieldAlert, ShieldCheck, ShieldPlus } from "lucide-react";
import { useComplianceTutorial } from "@canvas/components/flow/ComplianceTutorialContext";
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
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_TOOLTIP_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import {
  buildComplianceChannelMenuItems,
  type ComplianceChannelId,
  type ComplianceChannelVisualState,
} from "@canvas/lib/flow/complianceChannelMenuModel";
import type { ArkButtonState } from "@canvas/hooks/flow/node/resolveArkComplianceButtonState";
import type { DawnloadButtonState } from "@canvas/hooks/flow/node/resolveDawnloadComplianceButtonState";
import { cn } from "@canvas/lib/utils";

function StateIcon({
  state,
  className,
}: {
  state: ComplianceChannelVisualState;
  className?: string;
}) {
  if (state === "reviewing")
    return <Loader2 className={cn("h-4 w-4 animate-spin", className)} />;
  if (state === "approved")
    return <ShieldCheck className={cn("h-4 w-4", className)} />;
  if (state === "failed")
    return <ShieldAlert className={cn("h-4 w-4", className)} />;
  return <ShieldPlus className={cn("h-4 w-4", className)} />;
}

export interface ComplianceToolbarMenuProps {
  nodeId: string;
  arkState: ArkButtonState;
  dawnloadState: DawnloadButtonState;
  /** 任一侧 reviewing 时主按钮转圈 */
  isLoading?: boolean;
  onSelectChannel: (id: ComplianceChannelId) => void;
  className?: string;
}

export function ComplianceToolbarMenu({
  nodeId,
  arkState,
  dawnloadState,
  isLoading,
  onSelectChannel,
  className,
}: ComplianceToolbarMenuProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const [open, setOpen] = useState(false);
  const tutorial = useComplianceTutorial();
  const items = buildComplianceChannelMenuItems({ arkState, dawnloadState });

  useEffect(() => {
    if (!tutorial || tutorial.menuNodeIdToOpen !== nodeId) return;
    queueMicrotask(() => {
      setOpen(true);
      tutorial.acknowledgeMenuOpened(nodeId);
    });
  }, [tutorial, tutorial?.menuNodeIdToOpen, nodeId]);

  if (items.length === 0) return null;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next && tutorial) {
          const result = tutorial.requestShieldClick(nodeId);
          if (result === "blocked") return;
        }
        setOpen(next);
      }}
    >
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  FLOW_NODE_TOOLBAR_BUTTON_BASE,
                  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
                  className,
                )}
                aria-label={t("compliance")}
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldPlus className="h-4 w-4" />
                )}
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
            {t("compliance")}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={8}
        className="nodrag nopan nowheel prevent-zoom w-56 p-1"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
      >
        <TooltipProvider>
          {items.map((item) => (
            <Tooltip key={item.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-disabled={item.disabled || undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm",
                    item.disabled
                      ? "cursor-not-allowed opacity-50"
                      : "hover:bg-accent",
                  )}
                  onClick={() => {
                    if (item.disabled) return;
                    onSelectChannel(item.id);
                    setOpen(false);
                  }}
                >
                  <StateIcon state={item.visualState} />
                  <span className="min-w-0 flex-1 truncate">
                    {tTools(
                      `compliance.${item.id}.${item.visualState === "reviewing" ? "idle" : item.visualState}.label`,
                    )}
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {tTools(`compliance.${item.id}.${item.visualState}.tooltip`)}
              </TooltipContent>
            </Tooltip>
          ))}
        </TooltipProvider>
      </PopoverContent>
    </Popover>
  );
}
