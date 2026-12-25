"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { cn } from "@canvas/lib/utils";

type ProviderDiscountBadgeProps = {
  label: string;
  className?: string;
};

/** 模型促销角标：青色渐变底、斜体加粗 */
export function ProviderDiscountBadge({
  label,
  className,
}: ProviderDiscountBadgeProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const shown =
    label === "8折" ? tTools("discount.off20") : label === "5折" ? tTools("discount.off50") : label;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-primary px-1.5 text-[10px] font-bold italic leading-4 text-primary-foreground whitespace-nowrap",
        className,
      )}
      aria-label={label.includes("\u6298") ? t("discountAria", { label: shown }) : shown}
    >
      {shown}
    </span>
  );
}
