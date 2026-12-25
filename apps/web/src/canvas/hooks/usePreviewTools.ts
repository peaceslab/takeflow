"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

interface UsePreviewToolsOptions {
  /**
   * 要预览的媒体 URL 数组
   */
  urls: string[];
  /**
   * 媒体类型
   */
  type: "image" | "video" | "audio";
}

/**
 * 预览工具 Hook
 * 提供图片和视频的预览功能
 * 
 * 适用场景：
 * - 图片节点：全屏预览
 * - 视频节点：全屏预览
 * - 其他需要预览的节点
 */
export function usePreviewTools({
  urls,
  type,
}: UsePreviewToolsOptions) {
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const t = useTranslations("notices");

  /**
   * 处理全屏预览工具点击
   */
  const handleFullscreen = useCallback(() => {
    if (urls.length > 0) {
      setIsLightboxOpen(true);
    } else {
      const typeLabel =
        type === "image"
          ? t("typeImage")
          : type === "video"
            ? t("typeVideo")
            : type === "audio"
              ? t("typeAudio")
              : t("typeMedia");
      toast.error(t("noPreview", { type: typeLabel }));
    }
  }, [urls, type, t]);

  return {
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreen,
  };
}

