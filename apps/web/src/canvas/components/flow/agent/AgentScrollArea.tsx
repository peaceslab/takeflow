"use client";

import * as React from "react";
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area";
import { ScrollBar } from "@canvas/components/ui/scroll-area";
import { cn } from "@canvas/lib/utils";

/**
 * Agent panel ScrollArea: constrain Radix Viewport content to the panel width so
 * right-aligned bubbles / long content do not expand past overflow:hidden.
 * Keep this off the shared shadcn ScrollArea — it would affect Director
 * and other callers.
 */
const AGENT_VIEWPORT_CONTENT_CONSTRAINT =
  "[&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!min-w-0 [&_[data-radix-scroll-area-viewport]>div]:!w-full";

/**
 * Radix flips overflow between hidden and scroll as content crosses the
 * viewport. On classic scrollbars that width change reflows the thread,
 * the overflow disappears, and the scrollbar hides again. Lock both axes
 * so a reply cannot breathe the thread width. Native bars stay hidden by
 * Radix; the custom bar does not take layout space.
 */
const AGENT_VIEWPORT_STYLE: React.CSSProperties = {
  overflowX: "hidden",
  overflowY: "scroll",
};

type AgentScrollAreaProps = React.ComponentPropsWithoutRef<
  typeof ScrollAreaPrimitive.Root
> & {
  viewportRef?: React.Ref<HTMLDivElement>;
};

export const AgentScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  AgentScrollAreaProps
>(({ className, children, viewportRef, ...props }, ref) => (
  <ScrollAreaPrimitive.Root
    ref={ref}
    className={cn(
      "relative overflow-hidden",
      AGENT_VIEWPORT_CONTENT_CONSTRAINT,
      className,
    )}
    {...props}
  >
    <ScrollAreaPrimitive.Viewport
      ref={viewportRef}
      style={AGENT_VIEWPORT_STYLE}
      className="h-full w-full rounded-[inherit] overscroll-contain [overflow-anchor:none]"
    >
      {children}
    </ScrollAreaPrimitive.Viewport>
    <ScrollBar />
    <ScrollAreaPrimitive.Corner />
  </ScrollAreaPrimitive.Root>
));
AgentScrollArea.displayName = "AgentScrollArea";
