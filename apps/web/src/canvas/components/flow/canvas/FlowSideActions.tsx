"use client";

import { useTranslations } from "next-intl";

import { Grid3x3, LayoutGrid, Map, Share2 } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "@canvas/components/ui/tooltip";
import { FlowKeyboardHelp } from "@canvas/components/flow/FlowKeyboardHelp";
import { ZoomControls } from "@canvas/components/flow/ZoomControls";
import { AgentEntryButton } from "@canvas/components/flow/agent/AgentEntryButton";
import { cn } from "@canvas/lib/utils";

export type FlowSideActionsProps = {
  isMiniMapOpen: boolean;
  onToggleMiniMapOpen: () => void;

  isSnapToGrid: boolean;
  onToggleSnapToGrid: () => void;

  showEdges: boolean;
  onToggleShowEdges: () => void;

  onAutoLayout: () => void;

  canEdit?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  /** Agent 入口（画布右下角） */
  showAgent?: boolean;
};

const TOOL_BUTTON_CLASS =
  "flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100";

function toolButtonClass(active: boolean) {
  return cn(TOOL_BUTTON_CLASS, active && "bg-white/10 text-zinc-100");
}

export function FlowSideActions({
  isMiniMapOpen,
  onToggleMiniMapOpen,
  isSnapToGrid,
  onToggleSnapToGrid,
  showEdges,
  onToggleShowEdges,
  onAutoLayout,
  canEdit = true,
  canUndo = false,
  canRedo = false,
  showAgent = false,
}: FlowSideActionsProps) {
  const t = useTranslations("flow");

  return (
    <>
      <TooltipProvider>
        <div className="pointer-events-auto fixed bottom-5 left-5 z-20 flex items-center gap-2">
          <div className="flex h-8 items-center gap-0.5 rounded-xl border border-white/10 bg-[#2b2b2b] px-1 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={toolButtonClass(isMiniMapOpen)}
                  aria-label={t("side.map")}
                  aria-pressed={isMiniMapOpen}
                  onClick={onToggleMiniMapOpen}
                >
                  <Map className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <p>{t("side.minimap")}</p>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={toolButtonClass(isSnapToGrid)}
                  aria-label={t("side.snap")}
                  aria-pressed={isSnapToGrid}
                  onClick={onToggleSnapToGrid}
                >
                  <Grid3x3 className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <p>{isSnapToGrid ? t("side.snapOff") : t("side.snapOn")}</p>
              </TooltipContent>
            </Tooltip>
            {canEdit ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className={TOOL_BUTTON_CLASS}
                    aria-label={t("side.tidy")}
                    onClick={onAutoLayout}
                  >
                    <LayoutGrid className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <p>{t("side.tidy")}</p>
                </TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={toolButtonClass(showEdges)}
                  aria-label={t("side.edges")}
                  aria-pressed={showEdges}
                  onClick={onToggleShowEdges}
                >
                  <Share2 className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <p>{showEdges ? t("side.edgesOff") : t("side.edgesOn")}</p>
              </TooltipContent>
            </Tooltip>
            <FlowKeyboardHelp canUndo={canUndo} canRedo={canRedo} />
          </div>
          <ZoomControls />
        </div>
      </TooltipProvider>

      {showAgent ? <AgentEntryButton /> : null}
    </>
  );
}