"use client";

import * as React from "react";
import { cn } from "@canvas/lib/utils";
import {
  resolveChipCenterScrollBehavior,
  resolveHorizontalModeWheel,
  resolveModeItemCenteredScrollLeft,
} from "@canvas/lib/videoModeBehavior";

type ChipDragState = {
  pointerId: number;
  startX: number;
  startScrollLeft: number;
  moved: boolean;
};

export function HorizontalChipScroller({
  activeKey,
  className,
  children,
}: {
  activeKey?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const startFadeRef = React.useRef<HTMLDivElement>(null);
  const endFadeRef = React.useRef<HTMLDivElement>(null);
  const dragRef = React.useRef<ChipDragState | null>(null);
  const suppressClickRef = React.useRef(false);

  const updateAffordances = React.useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const maxScrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    if (startFadeRef.current) {
      startFadeRef.current.style.opacity = scroller.scrollLeft > 1 ? "1" : "0";
    }
    if (endFadeRef.current) {
      endFadeRef.current.style.opacity =
        scroller.scrollLeft < maxScrollLeft - 1 ? "1" : "0";
    }
  }, []);

  const centerActive = React.useCallback(
    (behavior: ScrollBehavior) => {
      if (!activeKey) return;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const button = scroller.querySelector<HTMLElement>(
        `[data-chip-key="${CSS.escape(activeKey)}"]`,
      );
      if (!button) return;
      const nextScrollLeft = resolveModeItemCenteredScrollLeft({
        containerWidth: scroller.clientWidth,
        scrollWidth: scroller.scrollWidth,
        itemOffsetLeft: button.offsetLeft,
        itemWidth: button.offsetWidth,
      });
      if (Math.abs(scroller.scrollLeft - nextScrollLeft) < 1) return;
      scroller.scrollTo({
        left: nextScrollLeft,
        behavior,
      });
    },
    [activeKey],
  );

  // Chrome 把 overflow 容器上的 React onWheel 注册成 passive，
  // 里面 preventDefault 会报错且拦不住外层弹窗滚动。改走原生非被动监听。
  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const onWheel = (event: WheelEvent) => {
      const { nextScrollLeft, shouldPreventDefault } =
        resolveHorizontalModeWheel({
          scrollLeft: scroller.scrollLeft,
          scrollWidth: scroller.scrollWidth,
          clientWidth: scroller.clientWidth,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
        });
      if (!shouldPreventDefault) return;
      event.preventDefault();
      event.stopPropagation();
      scroller.scrollLeft = nextScrollLeft;
      updateAffordances();
    };

    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, [updateAffordances]);

  const handlePointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startScrollLeft: scroller.scrollLeft,
        moved: false,
      };
    },
    [],
  );

  const handlePointerMove = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      const scroller = scrollerRef.current;
      if (!drag || !scroller || event.pointerId !== drag.pointerId) return;

      const dx = event.clientX - drag.startX;
      if (!drag.moved && Math.abs(dx) < 6) return;

      if (!drag.moved) {
        drag.moved = true;
        scroller.setPointerCapture(event.pointerId);
      }

      scroller.scrollLeft = drag.startScrollLeft - dx;
      updateAffordances();
    },
    [updateAffordances],
  );

  const endPointerDrag = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;

      const scroller = scrollerRef.current;
      if (scroller && drag.moved && scroller.hasPointerCapture(event.pointerId)) {
        scroller.releasePointerCapture(event.pointerId);
      }

      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      dragRef.current = null;
    },
    [],
  );

  const handleClickCapture = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!suppressClickRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClickRef.current = false;
    },
    [],
  );

  const itemCount = React.Children.count(children);
  const itemSignature = React.Children.toArray(children)
    .map((child) => {
      if (!React.isValidElement<{ "data-chip-key"?: string }>(child)) return "";
      return child.props["data-chip-key"] ?? "";
    })
    .join("\0");
  const hasLaidOutRef = React.useRef(false);
  const prevActiveKeyRef = React.useRef<string | undefined>(undefined);
  const prevItemCountRef = React.useRef(itemCount);
  const prevItemSignatureRef = React.useRef(itemSignature);

  React.useLayoutEffect(() => {
    const listChanged =
      prevItemCountRef.current !== itemCount ||
      prevItemSignatureRef.current !== itemSignature;
    const behavior = resolveChipCenterScrollBehavior({
      hasLaidOut: hasLaidOutRef.current,
      listChanged,
      previousActiveKey: prevActiveKeyRef.current,
      nextActiveKey: activeKey,
      reduceMotion: window.matchMedia("(prefers-reduced-motion: reduce)")
        .matches,
    });
    prevItemCountRef.current = itemCount;
    prevItemSignatureRef.current = itemSignature;
    prevActiveKeyRef.current = activeKey;

    const sync = () => {
      centerActive(behavior);
      updateAffordances();
    };

    sync();
    hasLaidOutRef.current = true;

    // 点选后的 smooth 不能再跟一帧 auto，否则动画会被掐掉，看起来像闪一下
    if (behavior !== "auto") return;

    const frame = window.requestAnimationFrame(sync);
    return () => window.cancelAnimationFrame(frame);
  }, [activeKey, centerActive, itemCount, itemSignature, updateAffordances]);

  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-muted/45 p-1", className)}>
      <div
        ref={scrollerRef}
        data-horizontal-chip-scroller=""
        className="scrollbar-hide flex cursor-grab select-none gap-1 overflow-x-auto overscroll-x-contain active:cursor-grabbing"
        onScroll={updateAffordances}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointerDrag}
        onPointerCancel={endPointerDrag}
        onLostPointerCapture={endPointerDrag}
        onClickCapture={handleClickCapture}
      >
        {children}
      </div>
      <div
        ref={startFadeRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-1 left-1 w-5 bg-linear-to-r from-muted/95 to-transparent opacity-0 transition-opacity"
      />
      <div
        ref={endFadeRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-1 right-1 w-5 bg-linear-to-l from-muted/95 to-transparent opacity-0 transition-opacity"
      />
    </div>
  );
}

export const horizontalChipClassName =
  "shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-center text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
