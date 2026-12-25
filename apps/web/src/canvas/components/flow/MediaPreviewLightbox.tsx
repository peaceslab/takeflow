"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Lightbox, { type Slide } from "yet-another-react-lightbox";
import Thumbnails from "yet-another-react-lightbox/plugins/thumbnails";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Fullscreen from "yet-another-react-lightbox/plugins/fullscreen";
import Video from "yet-another-react-lightbox/plugins/video";
import Download from "yet-another-react-lightbox/plugins/download";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/thumbnails.css";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  DOWNLOAD_LOADING_MIN_MS,
  buildCanvasNodeDownloadFileName,
  downloadSingleFile,
  resolveDownloadFileName,
} from "@canvas/lib/download";
// Video、Zoom 和 Fullscreen 插件的样式已包含在主样式文件中，无需单独导入

interface MediaPreviewLightboxProps {
  /**
   * 是否打开预览
   */
  open: boolean;
  /**
   * 关闭预览的回调
   */
  onClose: () => void;
  /**
   * 媒体类型：图片、视频或音频
   */
  type: "image" | "video" | "audio";
  /**
   * 媒体 URL 数组
   */
  urls: string[];
  /**
   * 初始显示的索引（可选，默认为 0）
   */
  index?: number;
  /** 下载文件名里的节点名称，与工具栏下载一致 */
  nodeName?: string;
}

function slideDownloadUrl(slide: Slide): string | undefined {
  const record = slide as Slide & {
    src?: string;
    sources?: { src?: string }[];
    download?: boolean | string | { url?: string };
  };
  if (typeof record.download === "string") return record.download;
  if (record.download && typeof record.download === "object" && record.download.url) {
    return record.download.url;
  }
  if (typeof record.src === "string") return record.src;
  const source = record.sources?.[0]?.src;
  return typeof source === "string" ? source : undefined;
}

/**
 * 媒体预览 Lightbox 组件
 * 支持图片和视频的全屏预览，带底部缩略图
 */
export function MediaPreviewLightbox({
  open,
  onClose,
  type,
  urls,
  index = 0,
  nodeName,
}: MediaPreviewLightboxProps) {
  const t = useTranslations("flow");
  const { canvasName, folderName } = useFlowContext();
  const downloadingRef = useRef(false);

  if (urls.length === 0) return null;

  // 根据类型将 URL 数组转换为 slides 格式
  const slides =
    type === "video"
      ? urls.map((url) => ({
          type: "video" as const,
          sources: [
            {
              src: url,
              type: "video/mp4", // 默认类型，实际类型会根据文件自动检测
            },
          ],
          controls: true, // 显示视频控制条
          autoPlay: false, // 不自动播放
          loop: false, // 不循环播放
        }))
      : type === "audio"
        ? urls.map((url) => ({
            type: "video" as const, // Lightbox 使用 video 类型来显示音频
            sources: [
              {
                src: url,
                type: "audio/mpeg", // 默认类型，实际类型会根据文件自动检测
              },
            ],
            controls: true, // 显示音频控制条
            autoPlay: false, // 不自动播放
            loop: false, // 不循环播放
          }))
        : urls.map((url) => ({
            src: url,
          }));

  // 根据类型选择插件
  // 视频和音频不支持缩放，但支持全屏和缩略图
  const plugins =
    type === "video" || type === "audio"
      ? [Video, Thumbnails, Fullscreen, Download]
      : [Thumbnails, Zoom, Fullscreen, Download];

  return (
    <Lightbox
      open={open}
      close={onClose}
      slides={slides}
      index={index}
      plugins={plugins}
      labels={{ Download: t("toolbar.download") }}
      download={{
        download: ({ slide }) => {
          if (downloadingRef.current) return;
          const url = slideDownloadUrl(slide);
          if (!url) return;
          downloadingRef.current = true;
          const startedAt = Date.now();
          const fileName = buildCanvasNodeDownloadFileName({
            folderName,
            canvasName,
            nodeName,
            sourceFileName: resolveDownloadFileName(url),
          });
          void downloadSingleFile(url, fileName).finally(async () => {
            const remaining = Math.max(0, DOWNLOAD_LOADING_MIN_MS - (Date.now() - startedAt));
            if (remaining > 0) {
              await new Promise((resolve) => setTimeout(resolve, remaining));
            }
            downloadingRef.current = false;
          });
        },
      }}
      carousel={{ finite: true }} // 禁用循环，到达最后一张时不再回到第一张
      thumbnails={{
        position: "bottom", // 缩略图位置在底部
        width: 120, // 缩略图宽度
        height: 80, // 缩略图高度
        border: 1, // 边框宽度
        borderRadius: 4, // 圆角
        padding: 4, // 内边距
        gap: 16, // 缩略图之间的间距
        imageFit: "contain", // 图片适应方式
        vignette: true, // 在缩略图轨道边缘显示渐变效果
        showToggle: true, // 在工具栏显示切换缩略图的按钮
        hidden: true, // 默认隐藏缩略图，用户可通过工具栏按钮切换显示
      }}
      zoom={{
        scrollToZoom: true, // 允许鼠标滚轮在光标位置进行缩放
        minZoom: 0.1, // 最小缩放比例
        maxZoomPixelRatio: 5, // 最大缩放比例（相对于原始像素密度）
        zoomInMultiplier: 1.8, // 点击缩放按钮时的单次放大倍率
        doubleTapDelay: 300, // 双击/双触缩放判定时间窗口（毫秒）
      }}
      video={{
        controls: true, // 视频控制条
        autoPlay: false, // 不自动播放
      }}
    />
  );
}

/**
 * Hook：使用媒体预览 Lightbox
 * 返回打开/关闭函数和组件
 */
export function useMediaPreviewLightbox() {
  const [isOpen, setIsOpen] = useState(false);
  const [previewConfig, setPreviewConfig] = useState<{
    type: "image" | "video" | "audio";
    urls: string[];
    index?: number;
    nodeName?: string;
  } | null>(null);

  const openPreview = (
    type: "image" | "video" | "audio",
    urls: string[],
    index?: number,
    nodeName?: string,
  ) => {
    if (urls.length === 0) return;
    setPreviewConfig({ type, urls, index, nodeName });
    setIsOpen(true);
  };

  const closePreview = () => {
    setIsOpen(false);
    setPreviewConfig(null);
  };

  const PreviewComponent = previewConfig ? (
    <MediaPreviewLightbox
      open={isOpen}
      onClose={closePreview}
      type={previewConfig.type}
      urls={previewConfig.urls}
      index={previewConfig.index}
      nodeName={previewConfig.nodeName}
    />
  ) : null;

  return {
    openPreview,
    closePreview,
    isOpen,
    PreviewComponent,
  };
}
