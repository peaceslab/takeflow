"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Tag } from "lucide-react";
import { useNodeId, useStore } from "@xyflow/react";
import { TITLE_TAG_COLORS, type TitleTagColorId } from "@canvas/lib/flow/titleTagColor";
import {
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_COLOR_SHELL_CLASS,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_ICON_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { cn } from "@canvas/lib/utils";

export function NodeToolbarTagColors() {
  const t = useTranslations("flow");
  const nodeId = useNodeId();
  const { updateNode, isReadOnly } = useFlowContext();
  const storedColor = useStore((state) => {
    if (!nodeId) return "";
    const node = state.nodeLookup.get(nodeId);
    const value = node?.data?.titleTagColor;
    return typeof value === "string" ? value : "";
  });
  const color = TITLE_TAG_COLORS.find((item) => item.id === storedColor) ?? null;
  const colorId = color?.id ?? null;
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current != null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  if (!nodeId || isReadOnly) return null;

  const clearCloseTimer = () => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const showPicker = () => {
    clearCloseTimer();
    setOpen(true);
  };

  const hidePickerSoon = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  };

  const pick = (next: TitleTagColorId | null, timestamp: number) => {
    updateNode(nodeId, {
      titleTagColor: next,
      titleTagColorAt: next == null ? null : timestamp,
    });
  };

  return (
    <div
      className="relative shrink-0"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseEnter={showPicker}
      onMouseLeave={hidePickerSoon}
    >
      <button
        type="button"
        className={cn(
          FLOW_NODE_TOOLBAR_BUTTON_BASE,
          FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
          open && "bg-white/10 text-white",
        )}
        aria-label={color ? t("titleBar.tag") : t("titleBar.setTag")}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((value) => !value)}
      >
        {color ? (
          <span
            className="block size-3.5 rounded-full"
            style={{ backgroundColor: color.color }}
          />
        ) : (
          <Tag className={FLOW_NODE_TOOLBAR_ICON_CLASS} strokeWidth={1.75} />
        )}
      </button>
      {open ? (
        <div
          className={cn(
            FLOW_NODE_TOOLBAR_COLOR_SHELL_CLASS,
            "absolute bottom-full left-0 z-20 mb-2",
          )}
          onMouseEnter={showPicker}
          onMouseLeave={hidePickerSoon}
        >
          {TITLE_TAG_COLORS.map((item) => {
            const selected = colorId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={cn(
                  "size-[18px] shrink-0 rounded-full outline-none transition-transform hover:scale-110",
                  selected && "ring-2 ring-white ring-offset-2 ring-offset-[#1c1c1e]",
                )}
                style={{ backgroundColor: item.color }}
                aria-label={t("titleBar.tagColor", { id: item.id })}
                aria-pressed={selected}
                onClick={() => pick(selected ? null : item.id, Date.now())}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
