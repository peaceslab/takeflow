"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

export function TitleTagHighlightProvider({
  activeId,
  children,
}: {
  activeId: string | null;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const flow = ref.current?.querySelector(".react-flow");
    if (!(flow instanceof HTMLElement)) return;
    if (activeId) flow.setAttribute("data-active-title-tag", activeId);
    else flow.removeAttribute("data-active-title-tag");
  }, [activeId]);
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}
