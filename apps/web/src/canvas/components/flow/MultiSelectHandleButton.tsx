"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { CirclePlus } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";

export interface MultiSelectHandleButtonProps {
  /** 按钮锚点的屏幕 X 坐标（框选区右边缘） */
  screenX: number;
  /** 按钮锚点的屏幕 Y 坐标（框选区垂直中心） */
  screenY: number;
  /** 拖拽开始时触发，由 useMultiSelectHandle 提供 */
  onPointerDown: (e: React.PointerEvent) => void;
}

const MAX_OFFSET = 20;

/**
 * 多选节点批量连线"+"按钮
 *
 * 与节点 CustomHandle 一致的磁性跟随效果：
 * - fixed 定位，左边缘贴着框选区右边缘
 * - w-20 h-20 悬停感应区，图标在区域内跟随鼠标，最大偏移 20px
 * - 鼠标离开时图标平滑回弹至中心
 */
export function MultiSelectHandleButton({
  screenX,
  screenY,
  onPointerDown,
}: MultiSelectHandleButtonProps) {
  const t = useTranslations("flow");
  const containerRef = useRef<HTMLDivElement>(null);
  const [iconPosition, setIconPosition] = useState({ x: 0, y: 0 });
  const [isHovering, setIsHovering] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const offsetX = Math.max(
      -MAX_OFFSET,
      Math.min(MAX_OFFSET, e.clientX - rect.left - rect.width / 2),
    );
    const offsetY = Math.max(
      -MAX_OFFSET,
      Math.min(MAX_OFFSET, e.clientY - rect.top - rect.height / 2),
    );
    setIconPosition({ x: offsetX, y: offsetY });
  };

  const handleMouseLeave = () => {
    setIsHovering(false);
    setIconPosition({ x: 0, y: 0 });
  };

  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* 左边缘贴着框选右边缘，向右延伸 w-20 悬停区域，与 CustomHandle 一致 */}
          <div
            ref={containerRef}
            className="fixed z-40 flex h-20 w-20 -translate-y-1/2 items-center justify-center"
            style={{ left: screenX, top: screenY }}
            onMouseMove={handleMouseMove}
            onMouseEnter={() => setIsHovering(true)}
            onMouseLeave={handleMouseLeave}
          >
            <CirclePlus
              className="h-6 w-6 cursor-crosshair text-muted-foreground transition-colors hover:text-foreground"
              style={{
                transform: `translate(${iconPosition.x}px, ${iconPosition.y}px)`,
                transition: isHovering ? "none" : "transform 0.3s ease",
              }}
              onPointerDown={onPointerDown}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8}>
          <p>{t("batchConnect")}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
