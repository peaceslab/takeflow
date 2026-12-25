"use client";

import { useTranslations } from "next-intl";
import type { ColorLutTool } from "@canvas/hooks/flow/node/useColorLutTools";
import { cn } from "@canvas/lib/utils";

export function ColorLutCompareButton({ tool }: { tool: ColorLutTool }) {
  const t = useTranslations("flow");
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-8 touch-none items-center gap-[7px] rounded-lg bg-[#1f1f22] py-0 pl-2.5 pr-3 text-xs leading-none text-[#d6d7db] transition-[background-color,color,transform] duration-150 hover:bg-[#26262a]",
        tool.isComparing && "scale-[0.97] bg-[#ececee] text-[#111] hover:bg-[#ececee]",
      )}
      disabled={!tool.canCompare || tool.isSubmitting}
      onPointerDown={(event) => {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 指针已经失效时仍然进入对比，松开靠 pointerup。
        }
        tool.setComparing(true);
      }}
      onPointerUp={() => tool.setComparing(false)}
      onPointerLeave={(event) => {
        let captured = false;
        try {
          captured = event.currentTarget.hasPointerCapture(event.pointerId);
        } catch {
          captured = false;
        }
        if (captured) return;
        tool.setComparing(false);
      }}
      onPointerCancel={() => tool.setComparing(false)}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        tool.setComparing(true);
      }}
      onKeyUp={(event) => {
        if (event.key !== " " && event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        tool.setComparing(false);
      }}
      onBlur={() => tool.setComparing(false)}
      aria-pressed={tool.isComparing}
    >
      <svg className="block size-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      <span className="leading-none">{t("colorLut.compare")}</span>
      <kbd
        className={cn(
          "inline-flex h-4 items-center rounded bg-white/5 px-1 font-sans text-[10px] leading-none text-[#77797f]",
          tool.isComparing && "bg-black/10 text-[#555]",
        )}
      >
        Space
      </kbd>
    </button>
  );
}
