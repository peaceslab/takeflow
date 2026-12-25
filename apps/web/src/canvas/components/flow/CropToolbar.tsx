"use client";

import { useTranslations } from "next-intl";

import { useMemo } from "react";
import { X, RotateCw, RotateCcw, FlipHorizontal, FlipVertical, ZoomIn, ZoomOut, Save } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@canvas/components/ui/select";
import { AspectRatioIcon } from "@canvas/components/ui/aspect-ratio-icon";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";

// 特殊的自由比例值（用于标识使用自由比例，无限制）
export const FREE_ASPECT_RATIO = -1;

// 常见的裁剪比例选项
export const ASPECT_RATIO_OPTIONS = [
  { label: "", value: FREE_ASPECT_RATIO },
  { label: "1:1", value: 1 },
  { label: "4:3", value: 4 / 3 },
  { label: "3:4", value: 3 / 4 },
  { label: "16:9", value: 16 / 9 },
  { label: "9:16", value: 9 / 16 },
  { label: "21:9", value: 21 / 9 },
] as const;

interface CropToolbarProps {
  onRotate: () => void;
  onRotateCounterClockwise: () => void;
  onFlipHorizontal: () => void;
  onFlipVertical: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onSave: () => void;
  onClose: () => void;
  isProcessing: boolean;
  aspectRatio?: number;
  onAspectRatioChange?: (aspectRatio: number | undefined) => void;
}

/**
 * 裁剪工具栏组件
 * 定位在节点上方，与画笔工具栏样式一致
 */
export function CropToolbar({
  onRotate,
  onRotateCounterClockwise,
  onFlipHorizontal,
  onFlipVertical,
  onZoomIn,
  onZoomOut,
  onReset,
  onSave,
  onClose,
  isProcessing,
  aspectRatio,
  onAspectRatioChange,
}: CropToolbarProps) {
  const t = useTranslations("flow");
  const followStyle = useCanvasNodeFollowStyle("bottom");
  // 获取当前选中的值（用于 Select 组件）
  // 使用 useMemo 优化，避免每次渲染都重新计算
  const currentValue = useMemo(() => {
    if (aspectRatio === undefined) return FREE_ASPECT_RATIO.toString();
    // 使用浮点数比较，允许小的误差
    const found = ASPECT_RATIO_OPTIONS.find((option) => {
      if (option.value === undefined || option.value === FREE_ASPECT_RATIO) return false;
      return Math.abs(option.value - aspectRatio) < 0.001;
    });
    return found?.value?.toString() || FREE_ASPECT_RATIO.toString();
  }, [aspectRatio]);

  return (
    <div
      className="absolute left-1/2 bottom-full mb-8 z-30 bg-background/95 backdrop-blur-sm border border-border/60 rounded-md px-3 py-2 shadow-lg flex items-center gap-3"
      style={followStyle}
    >
      {/* 裁剪比例选择器 */}
      {onAspectRatioChange && (
        <>
          <Select
            value={currentValue}
            onValueChange={(value) => {
              const ratio = parseFloat(value);
              if (!isNaN(ratio)) {
                // 如果是自由比例（-1），传递 undefined，表示无限制
                if (ratio === FREE_ASPECT_RATIO) {
                  onAspectRatioChange(undefined);
                } else {
                  onAspectRatioChange(ratio);
                }
              }
            }}
          >
            <SelectTrigger className="h-6 w-25 text-xs border-0 focus-visible:outline-none focus-visible:ring-0" disabled={isProcessing}>
              <SelectValue placeholder={t("crop.ratio")} />
            </SelectTrigger>
            <SelectContent>
              {ASPECT_RATIO_OPTIONS.map((option) => (
                <SelectItem
                  key={option.value.toString()}
                  value={option.value.toString()}
                >
                  <span className="flex items-center gap-2">
                    {option.value !== FREE_ASPECT_RATIO && (
                      <AspectRatioIcon value={option.label || "1:1"} />
                    )}
                    {option.label || t("crop.free")}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* 分隔线 */}
          <div className="h-6 w-px bg-border" />
        </>
      )}

      {/* 旋转和翻转工具 */}
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onRotateCounterClockwise}
          disabled={isProcessing}
          title={t("crop.rotateCcw")}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onRotate}
          disabled={isProcessing}
          title={t("crop.rotateCw")}
        >
          <RotateCw className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onFlipHorizontal}
          disabled={isProcessing}
          title={t("crop.flipH")}
        >
          <FlipHorizontal className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onFlipVertical}
          disabled={isProcessing}
          title={t("crop.flipV")}
        >
          <FlipVertical className="h-4 w-4" />
        </Button>
      </div>

      {/* 分隔线 */}
      <div className="h-6 w-px bg-border" />

      {/* 缩放工具 */}
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onZoomOut}
          disabled={isProcessing}
          title={t("crop.zoomOut")}
        >
          <ZoomOut className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onZoomIn}
          disabled={isProcessing}
          title={t("crop.zoomIn")}
        >
          <ZoomIn className="h-4 w-4" />
        </Button>
      </div>

      {/* 分隔线 */}
      <div className="h-6 w-px bg-border" />

      {/* 重置 */}
      <Button
        variant="outline"
        size="sm"
        onClick={onReset}
        disabled={isProcessing}
      >
        {t("crop.reset")}
      </Button>

      {/* 分隔线 */}
      <div className="h-6 w-px bg-border" />

      {/* 保存 */}
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        onClick={onSave}
        disabled={isProcessing}
        title={t("save")}
      >
        <Save className="h-4 w-4" />
      </Button>

      {/* 关闭 */}
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        onClick={onClose}
        disabled={isProcessing}
        title={t("crop.close")}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

