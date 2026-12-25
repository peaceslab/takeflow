"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  X,
  Eraser,
  Undo2,
  Redo2,
  Square,
  ArrowUpRight,
  Type,
  Diamond,
  Pencil,
  Loader2,
} from "lucide-react";
import { Slider } from "@canvas/components/ui/slider";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import type { DrawingTool } from "@canvas/components/flow/NodeDrawingCanvas";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import {
  FLOW_NODE_TOOLBAR_POSITION_CLASS,
  FLOW_NODE_TOOLBAR_TOOLTIP_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import { cn } from "@canvas/lib/utils";

interface DrawingToolbarProps {
  tool: DrawingTool;
  onToolChange: (tool: DrawingTool) => void;
  strokeWidth: number;
  strokeColor: string;
  onStrokeWidthChange: (width: number) => void;
  onStrokeColorChange: (color: string) => void;
  onClear: () => void;
  onUndo: () => void;
  onRedo?: () => void;
  onSave?: () => void;
  onClose?: () => void;
  /** 工具栏末尾「确认」——审核场景把标注加入意见附图 */
  onConfirm?: () => void;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  /** 确认中（上传标注图等）显示按钮 loading */
  confirmLoading?: boolean;
  canUndo: boolean;
  canRedo?: boolean;
  /** 底图未载入 Fabric 时为 true，禁用保存避免导出仅有笔迹 */
  saveDisabled?: boolean;
  /** 正在导出并创建结果节点，保存图标显示 loading */
  saveLoading?: boolean;
  /** 是否展示保存按钮，工作流审核场景由确认按钮统一保存 */
  showSave?: boolean;
  /** 是否展示关闭按钮 */
  showClose?: boolean;
  /** overlay：浮在父容器上方（画布节点）；inline：排在内容下方 */
  placement?: "overlay" | "inline";
  /** 紧凑单行工具栏（工作流弹窗） */
  compact?: boolean;
  className?: string;
}

const PRESET_COLORS = [
  "#FF0000",
  "#000000",
  "#FFFFFF",
  "#0000FF",
  "#00FF00",
  "#FFFF00",
  "#FF00FF",
  "#FFA500",
];

const TOOLS: { id: DrawingTool; icon: typeof Pencil; labelKey: string }[] = [
  { id: "pen", icon: Pencil, labelKey: "draw.pen" },
  { id: "eraser", icon: Eraser, labelKey: "draw.eraser" },
  { id: "arrow", icon: ArrowUpRight, labelKey: "draw.arrow" },
  { id: "rectangle", icon: Square, labelKey: "draw.rect" },
  { id: "text", icon: Type, labelKey: "draw.text" },
  { id: "select", icon: Diamond, labelKey: "draw.select" },
];

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-white/72 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
            active && "bg-white/14 text-white",
          )}
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={active}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

function DrawingToolbarFrame({
  tool,
  onToolChange,
  strokeWidth,
  strokeColor,
  onStrokeWidthChange,
  onStrokeColorChange,
  onClear,
  onUndo,
  onRedo,
  onSave,
  onClose,
  onConfirm,
  confirmLabel,
  confirmDisabled = false,
  confirmLoading = false,
  canUndo,
  canRedo = false,
  saveDisabled = false,
  saveLoading = false,
  showSave = true,
  showClose = true,
  placement = "overlay",
  compact = false,
  className,
  followStyle,
}: DrawingToolbarProps & {
  followStyle?: { transform: string; transformOrigin: string };
}) {
  const t = useTranslations("flow");
  const resolvedConfirmLabel = confirmLabel ?? t("draw.confirm");
  const doneDisabled = saveDisabled || saveLoading;

  return (
    <TooltipProvider delayDuration={200}>
      <div
        className={cn(
          "z-30 flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-[#1c1c1e]/96 px-1.5 py-1 shadow-[0_14px_36px_rgba(0,0,0,0.48)] backdrop-blur-xl",
          compact && "gap-0.5",
          placement === "overlay"
            ? cn(FLOW_NODE_TOOLBAR_POSITION_CLASS, "mb-10")
            : "relative w-full flex-nowrap justify-start overflow-x-auto",
          saveLoading && "pointer-events-none",
          className,
        )}
        style={followStyle}
      >
        {showClose ? (
          <ToolButton
            label={t("draw.closePen")}
            disabled={saveLoading}
            onClick={onClose}
          >
            <X className="size-4 shrink-0" strokeWidth={1.75} />
          </ToolButton>
        ) : null}

        {TOOLS.map(({ id, icon: Icon, labelKey }) => (
          <ToolButton
            key={id}
            label={t(labelKey)}
            active={tool === id}
            onClick={() => onToolChange(id)}
          >
            <Icon className="size-4 shrink-0" strokeWidth={1.75} />
          </ToolButton>
        ))}

        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
              aria-label={t("draw.pickColor")}
              title={t("draw.pickColor")}
            >
              <span
                className="block size-4 rounded-full ring-1 ring-white/30"
                style={{ backgroundColor: strokeColor }}
              />
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            sideOffset={10}
            className="nodrag nopan nowheel prevent-zoom w-52 border-white/10 bg-[#1c1c1e] p-3 text-white shadow-lg"
            onOpenAutoFocus={(event) => event.preventDefault()}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="mb-2 text-xs text-white/55">{t("draw.presets")}</div>
            <div className="grid grid-cols-4 gap-2">
              {PRESET_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={cn(
                    "size-8 rounded-full border transition-transform",
                    strokeColor === color
                      ? "scale-110 border-white"
                      : "border-white/15 hover:scale-105",
                  )}
                  style={{ backgroundColor: color }}
                  onClick={() => onStrokeColorChange(color)}
                  title={color}
                />
              ))}
            </div>
            <div className="mt-3 border-t border-white/10 pt-3">
              <div className="mb-1 text-xs text-white/55">{t("draw.custom")}</div>
              <input
                type="color"
                value={strokeColor}
                onChange={(event) => onStrokeColorChange(event.target.value)}
                className="h-8 w-full cursor-pointer rounded border border-white/10 bg-transparent"
              />
            </div>
            <div className="mt-3 border-t border-white/10 pt-3">
              <div className="mb-2 flex items-center justify-between text-xs text-white/55">
                <span>{t("draw.width")}</span>
                <span className="tabular-nums text-white/80">{strokeWidth}</span>
              </div>
              <Slider
                min={1}
                max={20}
                value={[strokeWidth]}
                onValueChange={(value) => onStrokeWidthChange(value[0])}
              />
            </div>
            <button
              type="button"
              className="mt-3 w-full rounded-lg bg-white/8 px-2 py-1.5 text-xs text-white/75 hover:bg-white/12 hover:text-white"
              onClick={onClear}
            >
              {t("draw.clear")}
            </button>
          </PopoverContent>
        </Popover>

        <ToolButton label={t("draw.undo")} disabled={!canUndo} onClick={onUndo}>
          <Undo2 className="size-4 shrink-0" strokeWidth={1.75} />
        </ToolButton>

        {onRedo ? (
          <ToolButton label={t("draw.redo")} disabled={!canRedo} onClick={onRedo}>
            <Redo2 className="size-4 shrink-0" strokeWidth={1.75} />
          </ToolButton>
        ) : null}

        {showSave ? (
          <button
            type="button"
            className="ml-1 inline-flex h-8 shrink-0 items-center rounded-full bg-[#d0d0d0] px-3.5 text-[13px] font-medium text-[#2a2a2a] transition-colors hover:bg-[#e4e4e4] disabled:cursor-not-allowed disabled:opacity-45"
            onClick={onSave}
            disabled={doneDisabled}
            title={
              saveLoading
                ? t("draw.saving")
                : saveDisabled
                  ? t("draw.loadingBg")
                  : t("draw.saveHint")
            }
          >
            {saveLoading ? (
              <Loader2 className="mr-1 size-3.5 animate-spin" />
            ) : null}
            {saveLoading ? t("draw.saving") : t("draw.done")}
          </button>
        ) : null}

        {onConfirm ? (
          <button
            type="button"
            className="ml-1 inline-flex h-8 shrink-0 items-center rounded-full bg-[#d0d0d0] px-3.5 text-[13px] font-medium text-[#2a2a2a] transition-colors hover:bg-[#e4e4e4] disabled:cursor-not-allowed disabled:opacity-45"
            onClick={onConfirm}
            disabled={confirmDisabled || confirmLoading}
            title={t("draw.addThumb")}
          >
            {confirmLoading ? (
              <Loader2 className="mr-1 size-3.5 animate-spin" />
            ) : null}
            {confirmLoading ? t("draw.confirmBusy") : resolvedConfirmLabel}
          </button>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

function CanvasDrawingToolbar(props: DrawingToolbarProps) {
  const followStyle = useCanvasNodeFollowStyle("bottom");
  return <DrawingToolbarFrame {...props} followStyle={followStyle} />;
}

export function DrawingToolbar(props: DrawingToolbarProps) {
  if ((props.placement ?? "overlay") === "inline") {
    return <DrawingToolbarFrame {...props} />;
  }
  return <CanvasDrawingToolbar {...props} />;
}
