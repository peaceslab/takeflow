"use client";

import { useTranslations } from "next-intl";

import { X } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { PanoramaViewer } from "@canvas/components/flow/PanoramaViewer";

interface PanoramaFullscreenDialogProps {
  open: boolean;
  onClose: () => void;
  src: string;
  title?: string;
}

/**
 * 全景图全屏预览弹窗
 * - 铺满整个视口，黑色背景
 * - 复用 PanoramaViewer（Three.js 球体渲染），支持鼠标拖拽旋转
 * - 左下角模式切换，右上角关闭按钮
 */
export function PanoramaFullscreenDialog({
  open,
  onClose,
  src,
  title,
}: PanoramaFullscreenDialogProps) {
  const t = useTranslations("flow");
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogPrimitive.Portal>
        {/* 遮罩 */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90" />

        {/* 全屏内容区 */}
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex flex-col bg-black outline-none"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="sr-only">
            {title ?? t("panoramaPreview")}
          </DialogPrimitive.Title>

          {/* 顶部栏：标题 + 关闭 */}
          <div className="flex items-center justify-between px-5 py-3 shrink-0 bg-black/60 backdrop-blur-sm">
            <span className="text-sm font-medium text-white/80 truncate">
              {title ?? t("panoramaPreview")}
            </span>
            <button
              onClick={onClose}
              className="text-white/60 hover:text-white transition-colors p-1 rounded"
              aria-label={t("close")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 全景查看器：全屏内无 React Flow 画布干扰，旋转始终有效 */}
          <div className="flex-1 relative cursor-grab active:cursor-grabbing">
            <PanoramaViewer src={src} className="w-full h-full" />

            {/* 操作提示（右下角） */}
            <div className="absolute bottom-5 right-5 z-10 text-white/30 text-xs pointer-events-none select-none">
              {t("panoramaHint")}
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
