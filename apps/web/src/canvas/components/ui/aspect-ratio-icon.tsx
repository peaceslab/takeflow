"use client";

import { cn } from "@canvas/lib/utils";

/**
 * 比例图标：外层 14×14，内部按宽高比显示方块，带边框和圆角，水平垂直居中。
 * 用于比例选择弹窗中每个比例项前面的视觉标识。
 */
export function AspectRatioIcon({ 
  value, 
  className 
}: { 
  value: string;
  className?: string;
}) {
  const ratio = (() => {
    const parts = String(value || "1:1").trim().split(":");
    const w = parseFloat(parts[0] || "1") || 1;
    const h = parseFloat(parts[1] || "1") || 1;
    return w / h;
  })();

  const size = 14;
  const innerW = ratio >= 1 ? size : size * ratio;
  const innerH = ratio >= 1 ? size / ratio : size;

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-sm"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <span
        className={cn("border border-foreground/40 rounded-[2px]", className)}
        style={{
          width: Math.max(2, innerW),
          height: Math.max(2, innerH),
        }}
      />
    </span>
  );
}
