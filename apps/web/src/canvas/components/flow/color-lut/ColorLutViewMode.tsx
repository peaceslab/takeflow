"use client";

import { useTranslations } from "next-intl";
import type { ColorLutCompareMode, ColorLutTool } from "@canvas/hooks/flow/node/useColorLutTools";
import { cn } from "@canvas/lib/utils";

const MODES: { id: ColorLutCompareMode; labelKey: "viewLine" | "viewDiag" | "viewSingle" | "viewSplit" }[] = [
  { id: "line", labelKey: "viewLine" },
  { id: "diag", labelKey: "viewDiag" },
  { id: "single", labelKey: "viewSingle" },
  { id: "split", labelKey: "viewSplit" },
];

function ModeIcon({ id }: { id: ColorLutCompareMode }) {
  if (id === "line") {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M12 3v18" />
      </svg>
    );
  }
  if (id === "diag") {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M15 3L9 21" />
      </svg>
    );
  }
  if (id === "split") {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="2" y="6" width="9" height="12" rx="2" />
        <rect x="13" y="6" width="9" height="12" rx="2" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
    </svg>
  );
}

export function ColorLutViewMode({ tool }: { tool: ColorLutTool }) {
  const t = useTranslations("flow");
  const labels = {
    viewLine: t("colorLut.viewLine"),
    viewDiag: t("colorLut.viewDiag"),
    viewSingle: t("colorLut.viewSingle"),
    viewSplit: t("colorLut.viewSplit"),
  };
  const index = Math.max(0, MODES.findIndex((mode) => mode.id === tool.compareMode));

  return (
    <div className="relative flex gap-0.5 rounded-lg bg-[#1f1f22] p-0.5" role="radiogroup" aria-label={t("colorLut.viewMode")}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0.5 top-0.5 h-7 w-[30px] rounded-md bg-[#2e2e33] shadow-[0_1px_3px_rgba(0,0,0,0.4)] transition-transform duration-300"
        style={{ transform: `translateX(${index * 32}px)` }}
      />
      {MODES.map((mode) => {
        const label = labels[mode.labelKey];
        const selected = tool.compareMode === mode.id;
        return (
          <button
            key={mode.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            disabled={tool.isSubmitting}
            className={cn(
              "group/mode relative flex h-7 w-[30px] items-center justify-center rounded-md text-[#6b6d74] transition-colors hover:text-[#c3c5ca] disabled:opacity-40",
              selected && "text-white",
            )}
            onClick={() => tool.setCompareMode(mode.id)}
          >
            <span className="pointer-events-none absolute bottom-9 left-1/2 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-md bg-[#2a2a2e] px-2 py-1 text-[11px] text-white opacity-0 transition group-hover/mode:translate-y-0 group-hover/mode:opacity-100">
              {label}
            </span>
            <ModeIcon id={mode.id} />
          </button>
        );
      })}
    </div>
  );
}
