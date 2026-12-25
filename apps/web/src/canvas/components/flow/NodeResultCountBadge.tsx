"use client";

import { ChevronDown } from "lucide-react";

export function NodeResultCountBadge({
  count,
  expanded,
  onToggleExpanded,
}: {
  count: number;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  return (
    <div className="nodrag nopan nowheel absolute top-2 left-2 z-30">
      <button
        type="button"
        className="flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-full bg-black/60 px-2 text-[11px] font-medium leading-none text-white shadow-sm transition-colors hover:bg-black/75"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onToggleExpanded();
        }}
      >
        <span>{`×${count}`}</span>
        <ChevronDown
          className="h-3 w-3 transition-transform duration-300"
          style={{ transform: expanded ? "rotate(-90deg)" : "rotate(0deg)" }}
        />
      </button>
    </div>
  );
}
