"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Grid3x3,
  LayoutGrid,
  Map,
  Share2,
  Plus,
  TextQuote,
  Image as ImageIcon,
  Video,
  Radio,
  Clapperboard,
  Globe,
  Upload,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "@canvas/components/ui/tooltip";
import { FlowKeyboardHelp } from "@canvas/components/flow/FlowKeyboardHelp";
import { ZoomControls } from "@canvas/components/flow/ZoomControls";
import { AgentEntryButton } from "@canvas/components/flow/agent/AgentEntryButton";
import { CLIP_TIMELINE_NODE_TYPE } from "@canvas/lib/flow/clipTimeline";
import { getNodeTypeDefaultName, type NodeType } from "@canvas/lib/flow/constants";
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

  onAddNode?: (nodeType: NodeType) => void;
};

type AddNodeItemConfig = {
  type: NodeType;
  label: string;
  icon: typeof TextQuote;
  iconColor: string;
  shortcut?: string;
};

const ADD_NODE_ITEMS: AddNodeItemConfig[] = [
  {
    type: "textNode",
    label: getNodeTypeDefaultName("textNode"),
    icon: TextQuote,
    iconColor: "text-emerald-400",
    shortcut: "T",
  },
  {
    type: "imageNode",
    label: getNodeTypeDefaultName("imageNode"),
    icon: ImageIcon,
    iconColor: "text-sky-400",
    shortcut: "I",
  },
  {
    type: "videoNode",
    label: getNodeTypeDefaultName("videoNode"),
    icon: Video,
    iconColor: "text-purple-400",
    shortcut: "V",
  },
  {
    type: "audioNode",
    label: getNodeTypeDefaultName("audioNode"),
    icon: Radio,
    iconColor: "text-amber-400",
  },
  {
    type: CLIP_TIMELINE_NODE_TYPE,
    label: getNodeTypeDefaultName(CLIP_TIMELINE_NODE_TYPE),
    icon: Clapperboard,
    iconColor: "text-rose-400",
  },
  {
    type: "panoramaNode",
    label: getNodeTypeDefaultName("panoramaNode"),
    icon: Globe,
    iconColor: "text-cyan-400",
  },
  {
    type: "uploadNode",
    label: getNodeTypeDefaultName("uploadNode"),
    icon: Upload,
    iconColor: "text-blue-400",
    shortcut: "U",
  },
];

function FlowAddNodeDial({
  onAddNode,
}: {
  onAddNode: (nodeType: NodeType) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  const handleMouseEnter = () => {
    clearTimer();
    setIsOpen(true);
  };

  const handleMouseLeave = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      setIsOpen(false);
    }, 240);
  };

  return (
    <div
      className="relative flex items-center"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* 向上展开的可添加节点按钮列表 */}
      <div
        className={cn(
          "absolute bottom-full left-0 mb-2 flex flex-col-reverse items-start gap-1.5 pb-1 pointer-events-none before:absolute before:inset-x-0 before:-bottom-3 before:h-3 before:content-['']",
          isOpen && "pointer-events-auto",
        )}
        role="menu"
        aria-label="可添加节点列表"
      >
        {ADD_NODE_ITEMS.map((item, index) => {
          const Icon = item.icon;
          return (
            <button
              key={item.type}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNode(item.type);
                setIsOpen(false);
              }}
              style={{
                transitionDelay: isOpen
                  ? `${index * 32}ms`
                  : `${(ADD_NODE_ITEMS.length - 1 - index) * 16}ms`,
              }}
              className={cn(
                "group flex h-8 items-center gap-2.5 rounded-xl border border-white/10 bg-[#222222]/95 px-3 py-1 text-xs font-medium text-zinc-200 shadow-[0_6px_22px_rgba(0,0,0,0.5)] backdrop-blur-md transition-all duration-200 ease-out hover:scale-105 hover:border-[#c4d6f4]/60 hover:bg-[#2c2c2c] hover:text-white hover:shadow-[0_0_18px_rgba(196,214,244,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer whitespace-nowrap",
                isOpen
                  ? "opacity-100 translate-y-0 scale-100"
                  : "opacity-0 translate-y-3.5 scale-90",
              )}
            >
              <Icon
                className={cn(
                  "size-3.5 shrink-0 transition-transform duration-150 group-hover:scale-115",
                  item.iconColor,
                )}
                strokeWidth={2}
              />
              <span className="tracking-wide">{item.label}</span>
              {item.shortcut && (
                <kbd className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded border border-white/10 bg-white/5 px-1 font-sans text-[10px] text-zinc-400 group-hover:border-[#c4d6f4]/30 group-hover:text-[#c4d6f4]">
                  {item.shortcut}
                </kbd>
              )}
            </button>
          );
        })}
      </div>

      {/* 左下角 + 号触发按钮 */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          "group relative flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#2b2b2b] text-zinc-300 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition-all duration-300 hover:border-[#c4d6f4]/60 hover:text-[#c4d6f4] hover:shadow-[0_0_18px_rgba(196,214,244,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
          isOpen && "border-[#c4d6f4] bg-[#333333] text-[#c4d6f4] shadow-[0_0_20px_rgba(196,214,244,0.35)]",
        )}
        aria-label="添加节点"
        title="添加节点"
        aria-expanded={isOpen}
      >
        <Plus
          className={cn(
            "h-4 w-4 transition-transform duration-300 ease-out",
            isOpen && "rotate-45 scale-110",
          )}
          strokeWidth={2.2}
        />
        <span
          className={cn(
            "absolute -top-0.5 -right-0.5 size-2 rounded-full bg-[#c4d6f4] opacity-0 transition-opacity duration-200",
            isOpen && "opacity-100 shadow-[0_0_8px_#c4d6f4]",
          )}
        />
      </button>
    </div>
  );
}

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
  onAddNode,
}: FlowSideActionsProps) {
  const t = useTranslations("flow");

  return (
    <>
      <TooltipProvider>
        <div className="pointer-events-auto fixed bottom-5 left-5 z-20 flex items-center gap-2">
          {canEdit && onAddNode ? (
            <FlowAddNodeDial onAddNode={onAddNode} />
          ) : null}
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