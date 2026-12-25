"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getViewportForBounds,
  useReactFlow,
  useStore,
  type Node,
} from "@xyflow/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";
import { resolveCanvasZoomLock } from "@canvas/lib/flow/canvasZoomLock";
import { cn } from "@canvas/lib/utils";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function Shortcut({ children }: { children: string }) {
  return <span className="shrink-0 text-[11px] text-white/35">{children}</span>;
}

export function ZoomControls() {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(
    () => bindCanvasTools(canvasMessages),
    [canvasMessages],
  );
  const { zoomTo, zoomIn, zoomOut, getNodes, getNodesBounds, setViewport } = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  const flowWidth = useStore((state) => state.width);
  const flowHeight = useStore((state) => state.height);
  const hasSelection = useStore((state) => state.nodes.some((node) => node.selected));
  const [open, setOpen] = useState(false);
  const locked = useFlowExpandInteractionStore((s) => s.locked);
  const blockSelection = useFlowExpandInteractionStore((s) => s.blockSelection);
  const zoomLock = resolveCanvasZoomLock({ locked, blockSelection }, tTools);
  const expandBlocksZoom = zoomLock.blocked;
  const percent = Math.round(zoom * 100);

  const isMac = useMemo(() => {
    if (typeof window === "undefined") return false;
    return /Mac|iPhone|iPad|iPod/.test(navigator.platform) || /Mac/.test(navigator.userAgent);
  }, []);
  const mod = isMac ? "⌘" : "Ctrl";

  const fitNodes = useCallback((nodes: Node[], padding: number) => {
    if (expandBlocksZoom || nodes.length === 0 || flowWidth <= 0 || flowHeight <= 0) return;
    const bounds = getNodesBounds(nodes);
    const viewport = getViewportForBounds(bounds, flowWidth, flowHeight, MIN_ZOOM, MAX_ZOOM, padding);
    void setViewport(viewport, { duration: 200 });
  }, [expandBlocksZoom, flowWidth, flowHeight, getNodesBounds, setViewport]);

  const fitCanvas = useCallback(() => {
    fitNodes(getNodes(), 0.16);
  }, [fitNodes, getNodes]);

  const fitSelection = useCallback(() => {
    fitNodes(
      getNodes().filter((node) => node.selected),
      0.2,
    );
  }, [fitNodes, getNodes]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (expandBlocksZoom || isTypingTarget(event.target)) return;
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.code === "Digit1") {
          event.preventDefault();
          fitCanvas();
        } else if (event.code === "Digit2") {
          event.preventDefault();
          fitSelection();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key === "1") {
        event.preventDefault();
        void zoomTo(1, { duration: 160 });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandBlocksZoom, fitCanvas, fitSelection, zoomTo]);

  const setZoom = (next: number) => {
    if (expandBlocksZoom) return;
    void zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)), { duration: 160 });
  };

  const run = (action: () => void) => {
    action();
    setOpen(false);
  };

  const itemClass =
    "flex w-full items-center justify-between gap-6 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-zinc-100 hover:bg-white/8 disabled:pointer-events-none disabled:text-zinc-500";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={expandBlocksZoom}
          aria-label={zoomLock.reason ?? t("zoomMenu.label")}
          title={expandBlocksZoom ? zoomLock.reason : undefined}
          className={cn(
            "flex h-8 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-[#2b2b2b] px-2.5 text-[12px] tabular-nums text-zinc-100 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition-colors hover:bg-[#333] disabled:pointer-events-none disabled:opacity-50",
            open && "bg-[#333]",
          )}
        >
          {percent}%
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        className="w-56 rounded-xl border-white/10 bg-[#2a2a2a] p-1.5 shadow-xl"
      >
        <button type="button" className={itemClass} disabled={expandBlocksZoom} onClick={() => run(() => zoomIn({ duration: 160 }))}>
          <span>{t("zoomMenu.zoomIn")}</span>
          <Shortcut>{`${mod} + +`}</Shortcut>
        </button>
        <button type="button" className={itemClass} disabled={expandBlocksZoom} onClick={() => run(() => zoomOut({ duration: 160 }))}>
          <span>{t("zoomMenu.zoomOut")}</span>
          <Shortcut>{`${mod} + -`}</Shortcut>
        </button>
        <button type="button" className={itemClass} disabled={expandBlocksZoom} onClick={() => run(fitCanvas)}>
          <span>{t("zoomMenu.fitCanvas")}</span>
          <Shortcut>Shift + 1</Shortcut>
        </button>
        <button
          type="button"
          className={itemClass}
          disabled={expandBlocksZoom || !hasSelection}
          onClick={() => run(fitSelection)}
        >
          <span>{t("zoomMenu.fitSelection")}</span>
          <Shortcut>Shift + 2</Shortcut>
        </button>
        <div className="my-1 h-px bg-white/8" />
        <button type="button" className={itemClass} disabled={expandBlocksZoom} onClick={() => run(() => setZoom(0.5))}>
          <span>{t("zoomMenu.zoom50")}</span>
        </button>
        <button type="button" className={itemClass} disabled={expandBlocksZoom} onClick={() => run(() => setZoom(1))}>
          <span>{t("zoomMenu.zoom100")}</span>
          <Shortcut>{`${mod} + 1`}</Shortcut>
        </button>
        <button type="button" className={itemClass} disabled={expandBlocksZoom} onClick={() => run(() => setZoom(2))}>
          <span>{t("zoomMenu.zoom200")}</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}
