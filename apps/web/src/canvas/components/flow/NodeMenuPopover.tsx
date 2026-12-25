"use client";

import { useEffect, useRef, type ComponentType } from "react";
import { useTranslations } from "next-intl";
import { Clapperboard, Globe, Image, Radio, TextQuote, Upload, Video } from "lucide-react";
import { CLIP_TIMELINE_NODE_TYPE } from "@canvas/lib/flow/clipTimeline";
import { getNodeTypeDefaultName, type NodeType } from "@canvas/lib/flow/constants";

interface NodeMenuPopoverProps {
  onSelectNode: (nodeType: NodeType) => void;
}

type MenuItem = {
  type: NodeType;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  bodyKey: string;
  /** 菜单打开时按这个键直接添加 */
  shortcut?: string;
};

const ITEMS: MenuItem[] = [
  { type: "textNode", icon: TextQuote, bodyKey: "menu.textBody", shortcut: "T" },
  { type: "imageNode", icon: Image, bodyKey: "menu.imageBody", shortcut: "I" },
  { type: "videoNode", icon: Video, bodyKey: "menu.videoBody", shortcut: "V" },
  { type: "audioNode", icon: Radio, bodyKey: "menu.audioBody" },
  { type: CLIP_TIMELINE_NODE_TYPE, icon: Clapperboard, bodyKey: "menu.timelineBody" },
  { type: "panoramaNode", icon: Globe, bodyKey: "menu.panoramaBody" },
  { type: "uploadNode", icon: Upload, bodyKey: "menu.uploadBody", shortcut: "U" },
];

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function NodeMenuPopover({ onSelectNode }: NodeMenuPopoverProps) {
  const t = useTranslations("flow");
  const onSelectRef = useRef(onSelectNode);
  useEffect(() => {
    onSelectRef.current = onSelectNode;
  }, [onSelectNode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (isTypingTarget(event.target)) return;
      const item = ITEMS.find((entry) => entry.shortcut === event.key.toUpperCase());
      if (!item) return;
      event.preventDefault();
      event.stopPropagation();
      onSelectRef.current(item.type);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return (
    <div className="w-[248px] p-1.5">
      <div className="px-2.5 pt-1.5 pb-1 text-xs text-zinc-500">{t("menu.addNode")}</div>
      {ITEMS.map(({ type, icon: Icon, bodyKey, shortcut }) => (
        <button
          key={type}
          type="button"
          onClick={() => onSelectNode(type)}
          className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left outline-none transition-colors hover:bg-white/[0.07] focus-visible:bg-white/[0.07]"
        >
          <Icon className="size-[18px] shrink-0 text-zinc-300" strokeWidth={1.75} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-zinc-100">{getNodeTypeDefaultName(type)}</span>
            <span className="hidden truncate text-xs text-zinc-500 group-hover:block group-focus-visible:block">
              {t(bodyKey)}
            </span>
          </span>
          {shortcut ? (
            <kbd className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.06] px-1 font-sans text-[11px] text-zinc-400">
              {shortcut}
            </kbd>
          ) : null}
        </button>
      ))}
    </div>
  );
}
