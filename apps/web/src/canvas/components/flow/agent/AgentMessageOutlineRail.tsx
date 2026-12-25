"use client";

import { useTranslations } from "next-intl";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type RefObject,
} from "react";
import {
  Tooltip,
  TooltipArrow,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import type { ChatUiMessage } from "@canvas/hooks/agent/useAgentRunStream";

export function agentUserMessageDomId(messageId: string) {
  return `agent-user-msg-${messageId}`;
}

function previewText(content: string, max = 72): string {
  const normalized = content.replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max)}…`;
}

/** Distance from focus → width (px) + white alpha. Right-aligned ticks. */
function tickVisual(distance: number): { width: number; alpha: number } {
  if (distance <= 0) return { width: 20, alpha: 0.96 };
  return {
    width: Math.max(5, 15 - (distance - 1) * 1.75),
    alpha: Math.max(0.07, 0.56 * 0.62 ** (distance - 1)),
  };
}

const DEFAULT_TICK_VISUAL = { width: 7, alpha: 0.18 } as const;
const RAIL_HEIGHT_RATIO = 0.6;
const TICK_ROW_HEIGHT_PX = 10;
const TICK_GAP_PX = 4;
const RAIL_VERTICAL_PADDING_PX = 8;

type AgentMessageOutlineRailProps = {
  messages: ChatUiMessage[];
  viewportRef: RefObject<HTMLDivElement | null>;
};

/**
 * Right-edge scrubber: equal-gap ticks, oldest→newest upward stack.
 * Ticks stay neutral until hover. Hover creates a temporary visual focus and
 * moves the neighboring decay with the pointer; reading position is navigation
 * state only and has no persistent visual highlight.
 */
export function AgentMessageOutlineRail({
  messages,
  viewportRef,
}: AgentMessageOutlineRailProps) {
  const t = useTranslations("flow");
  const userMessages = useMemo(
    () => messages.filter((m) => m.role === "user"),
    [messages],
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [visibleTickCount, setVisibleTickCount] = useState(24);

  const recomputeActive = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || userMessages.length === 0) {
      setActiveId(null);
      return;
    }
    const viewportTop = viewport.getBoundingClientRect().top;
    const threshold = viewportTop + 56;
    let next: string | null = userMessages[0]?.id ?? null;
    for (const msg of userMessages) {
      const el = document.getElementById(agentUserMessageDomId(msg.id));
      if (!el) continue;
      if (el.getBoundingClientRect().top <= threshold) {
        next = msg.id;
      }
    }
    setActiveId(next);
  }, [userMessages, viewportRef]);

  const userIdsKey = userMessages.map((m) => m.id).join("|");

  const recomputeVisibleTickCount = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const availableHeight = viewport.clientHeight * RAIL_HEIGHT_RATIO;
    const next = Math.max(
      1,
      Math.floor(
        (availableHeight - RAIL_VERTICAL_PADDING_PX + TICK_GAP_PX) /
          (TICK_ROW_HEIGHT_PX + TICK_GAP_PX),
      ),
    );
    setVisibleTickCount((current) => (current === next ? current : next));
  }, [viewportRef]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const frame = window.requestAnimationFrame(() => {
      recomputeActive();
      recomputeVisibleTickCount();
    });
    viewport.addEventListener("scroll", recomputeActive, { passive: true });
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            recomputeActive();
            recomputeVisibleTickCount();
          })
        : null;
    ro?.observe(viewport);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", recomputeActive);
      ro?.disconnect();
    };
  }, [recomputeActive, recomputeVisibleTickCount, viewportRef, userIdsKey]);

  const jumpTo = useCallback(
    (messageId: string) => {
      const viewport = viewportRef.current;
      const el = document.getElementById(agentUserMessageDomId(messageId));
      if (!viewport || !el) return;
      const vRect = viewport.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const nextTop = viewport.scrollTop + (eRect.top - vRect.top) - 12;
      viewport.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
      setActiveId(messageId);
    },
    [viewportRef],
  );

  const visibleMessages = useMemo(
    () => userMessages.slice(-visibleTickCount),
    [userMessages, visibleTickCount],
  );

  const activeIndex = useMemo(() => {
    if (visibleMessages.length === 0) return -1;
    const idx = activeId
      ? visibleMessages.findIndex((m) => m.id === activeId)
      : -1;
    return idx;
  }, [activeId, visibleMessages]);

  const hoveredIndex = useMemo(() => {
    if (!hoveredId) return -1;
    return visibleMessages.findIndex(
      (message) => message.id === hoveredId,
    );
  }, [hoveredId, visibleMessages]);

  if (userMessages.length === 0) {
    return null;
  }

  return (
    <TooltipProvider delayDuration={120}>
      <nav
        aria-label={t("outline.label")}
        className="pointer-events-none absolute right-1.5 top-1/2 z-10 flex max-h-[60%] w-7 -translate-y-1/2 flex-col items-end gap-1 overflow-hidden py-1"
        onMouseLeave={() => setHoveredId(null)}
      >
        {visibleMessages.map((msg, index) => {
          const distance =
            hoveredIndex >= 0 ? Math.abs(index - hoveredIndex) : -1;
          const visual =
            distance >= 0 ? tickVisual(distance) : DEFAULT_TICK_VISUAL;
          const isVisualFocus = distance === 0;
          const isReadingPosition = index === activeIndex;

          return (
            <Tooltip key={msg.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t("outline.jump", { preview: previewText(msg.content, 40) || t("outline.empty") })}
                  aria-current={isReadingPosition ? "true" : undefined}
                  className="pointer-events-auto flex h-2.5 w-7 shrink-0 items-center justify-end"
                  onClick={() => jumpTo(msg.id)}
                  onMouseEnter={() => setHoveredId(msg.id)}
                  onFocus={() => setHoveredId(msg.id)}
                  onBlur={() => setHoveredId(null)}
                >
                  <span
                    className="block rounded-full transition-[width,background-color,height] duration-150 ease-out"
                    style={{
                      width: visual.width,
                      height: isVisualFocus ? 2 : 1,
                      backgroundColor: `rgba(255, 255, 255, ${visual.alpha})`,
                    }}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="left"
                align="center"
                sideOffset={10}
                className="w-72 max-w-[calc(100vw-3rem)] rounded-lg border border-white/15 bg-[#303033] px-3.5 py-3 text-sm font-normal text-white"
                style={{
                  boxShadow:
                    "0 14px 36px rgba(0, 0, 0, 0.58), 0 2px 8px rgba(0, 0, 0, 0.32)",
                }}
              >
                <p className="line-clamp-4 whitespace-pre-wrap break-words leading-5 text-white/95">
                  {previewText(msg.content, 220) || t("outline.empty")}
                </p>
                <TooltipArrow
                  style={{
                    fill: "#303033",
                    stroke: "rgba(255, 255, 255, 0.15)",
                  }}
                />
              </TooltipContent>
            </Tooltip>
          );
        })}
      </nav>
    </TooltipProvider>
  );
}
