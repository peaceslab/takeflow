"use client";

import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import {
  buildCanvasNodeDownloadFileName,
  downloadSingleFile,
  resolveDownloadFileName,
} from "@canvas/lib/download";

/** 下载按钮最短 loading 时长，避免连点触发多次下载 */
const DOWNLOAD_LOADING_MIN_MS = 600;

interface UseCommonNodeToolsOptions {
  /**
   * 要下载的文件 URL 数组
   */
  urls: string[];
  /**
   * 文件类型（用于错误提示）
   */
  fileType?: "image" | "video" | "audio" | "file";
  /** 下载文件名中的节点名称 */
  nodeName?: string;
}

/**
 * 通用节点工具 Hook
 * 提供所有节点类型都可能需要的通用功能
 * 
 * 适用场景：
 * - 下载功能（图片、视频、文本都可能需要）
 * - 复制功能（文本、图片 URL 等）
 * - 其他通用操作
 */
export function useCommonNodeTools({
  urls,
  fileType = "file",
  nodeName,
}: UseCommonNodeToolsOptions) {
  const [isDownloading, setIsDownloading] = useState(false);
  const downloadingRef = useRef(false);
  const t = useTranslations("notices");
  const { canvasName, folderName } = useFlowContext();

  /**
   * 处理下载工具点击（loading 期间禁用，防止连点多次下载）
   */
  const handleDownload = useCallback(async () => {
    if (downloadingRef.current) return;

    if (urls.length === 0) {
      const typeLabel =
        fileType === "image"
          ? t("typeImage")
          : fileType === "video"
            ? t("typeVideo")
            : fileType === "audio"
              ? t("typeAudio")
              : t("typeFile");
      toast.error(t("noDownload", { type: typeLabel }));
      return;
    }

    downloadingRef.current = true;
    setIsDownloading(true);

    const startedAt = Date.now();

    try {
      const fileName = buildCanvasNodeDownloadFileName({
        folderName,
        canvasName,
        nodeName,
        sourceFileName: resolveDownloadFileName(urls[0]),
      });
      await downloadSingleFile(urls[0], fileName);
    } finally {
      const elapsed = Date.now() - startedAt;
      const remaining = Math.max(0, DOWNLOAD_LOADING_MIN_MS - elapsed);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      downloadingRef.current = false;
      setIsDownloading(false);
    }
  }, [urls, fileType, nodeName, canvasName, folderName, t]);

  return {
    handleDownload,
    isDownloading,
  };
}

