"use client";

import { useTranslations } from "next-intl";

import type React from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import { Button } from "@canvas/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import { EmptyCanvasHint } from "@canvas/components/flow/canvas/EmptyCanvasHint";
import { Download, Folders, Loader2 } from "lucide-react";
import { NodeMenuPopover } from "@canvas/components/flow/NodeMenuPopover";
import { MultiSelectHandleButton } from "@canvas/components/flow/MultiSelectHandleButton";
import { GroupLayoutPicker } from "@canvas/components/flow/GroupLayoutPicker";
import { HandleMenu } from "@canvas/components/flow/HandleMenu";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { HandleMenuState } from "@canvas/hooks/flow/canvas/useFlowCanvasController";
import type { GroupLayoutType } from "@canvas/lib/flow/grouping";

export type FlowCanvasOverlaysProps = {
  isEmpty: boolean;

  isNodeMenuOpen: boolean;
  setIsNodeMenuOpen: (open: boolean) => void;
  doubleClickPosition: { x: number; y: number } | null;
  onAddNode: (nodeType: NodeType) => void;

  handleMenuState: HandleMenuState | null;
  onHandleMenuOpenChange: (open: boolean) => void;
  onHandleMenuSelect: (nodeType: NodeType) => void;

  groupToolbar:
    | {
        visible: true;
        x: number;
        y: number;
        showGroupButton: boolean;
        showLayoutButton: boolean;
        downloadCount: number;
        showDownloadButton: boolean;
        downloadDisabled: boolean;
        downloadTooltip: string;
      }
    | { visible: false };
  onGroupSelected: () => void;
  onLayoutSelection: (layout: GroupLayoutType) => void;
  onDownloadSelection: () => void;
  isDownloadSelectionLoading?: boolean;

  /** 多选节点时右侧"+"批量连线按钮的屏幕位置 */
  multiSelectHandlePosition:
    | { visible: true; screenX: number; screenY: number }
    | { visible: false };
  /** "+"按钮按下时触发拖拽 */
  onMultiSelectHandlePointerDown: (e: React.PointerEvent) => void;
  canEdit?: boolean;
};

export function FlowCanvasOverlays({
  isEmpty,

  isNodeMenuOpen,
  setIsNodeMenuOpen,
  doubleClickPosition,
  onAddNode,

  handleMenuState,
  onHandleMenuOpenChange,
  onHandleMenuSelect,

  groupToolbar,
  onGroupSelected,
  onLayoutSelection,
  onDownloadSelection,
  isDownloadSelectionLoading = false,
  multiSelectHandlePosition,
  onMultiSelectHandlePointerDown,
  canEdit = true,
}: FlowCanvasOverlaysProps) {
  const t = useTranslations("flow");
  return (
    <>
      {/* 多选节点批量连线"+"按钮（与节点 CustomHandle 磁性跟随效果一致） */}
      {canEdit && multiSelectHandlePosition.visible && (
        <MultiSelectHandleButton
          screenX={multiSelectHandlePosition.screenX}
          screenY={multiSelectHandlePosition.screenY}
          onPointerDown={onMultiSelectHandlePointerDown}
        />
      )}

      {canEdit && groupToolbar.visible && (
        <TooltipProvider delayDuration={200}>
          <div
            className="fixed z-30 flex items-center gap-1 -translate-x-1/2 -translate-y-full rounded-lg border border-border/60 bg-background/95 p-1 shadow-lg backdrop-blur-sm"
            style={{ left: groupToolbar.x, top: groupToolbar.y }}
          >
            {groupToolbar.showLayoutButton && (
              <GroupLayoutPicker
                variant="secondary"
                onSelect={onLayoutSelection}
              />
            )}
            {groupToolbar.showDownloadButton && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 gap-1.5 px-2 text-xs"
                      disabled={
                        groupToolbar.downloadDisabled || isDownloadSelectionLoading
                      }
                      aria-busy={isDownloadSelectionLoading}
                      onClick={onDownloadSelection}
                    >
                      {isDownloadSelectionLoading ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="mr-1 h-4 w-4" />
                      )}
                      {t("overlay.batchDownload", { count: groupToolbar.downloadCount })}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <p>{groupToolbar.downloadTooltip}</p>
                </TooltipContent>
              </Tooltip>
            )}
            {groupToolbar.showGroupButton && (
              <Button
                size="sm"
                variant="secondary"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={onGroupSelected}
              >
                <Folders className="mr-1 h-4 w-4" />
                {t("overlay.group")}
              </Button>
            )}
          </div>
        </TooltipProvider>
      )}

      {/* 空画布提示 */}
      {canEdit && isEmpty && <EmptyCanvasHint />}

      {/* 双击菜单：添加节点菜单 */}
      {canEdit && isNodeMenuOpen && doubleClickPosition && (
        <Popover
          open={isNodeMenuOpen}
          onOpenChange={(open) => setIsNodeMenuOpen(open)}
        >
          <PopoverTrigger asChild>
            <div
              style={{
                position: "fixed",
                left: doubleClickPosition.x,
                top: doubleClickPosition.y,
                width: 1,
                height: 1,
                pointerEvents: "none",
                opacity: 0,
              }}
            />
          </PopoverTrigger>
          <PopoverContent
            className="w-auto rounded-2xl border-white/10 bg-[#1c1c1c] p-0 shadow-[0_16px_40px_rgba(0,0,0,0.5)] transition-all duration-200 data-[state=closed]:opacity-0 data-[state=closed]:translate-y-1 data-[state=open]:opacity-100 data-[state=open]:translate-y-0"
            side="right"
            align="start"
            onOpenAutoFocus={(e) => e.preventDefault()}
          >
            <NodeMenuPopover onSelectNode={onAddNode} />
          </PopoverContent>
        </Popover>
      )}

      {/* Handle 菜单弹窗 */}
      {canEdit && handleMenuState && (
        <HandleMenu
          open={!!handleMenuState}
          onOpenChange={onHandleMenuOpenChange}
          screenPosition={handleMenuState.screenPosition}
          options={handleMenuState.options}
          onSelect={onHandleMenuSelect}
        />
      )}
    </>
  );
}
