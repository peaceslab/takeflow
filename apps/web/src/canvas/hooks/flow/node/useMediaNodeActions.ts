"use client";

import type { Node } from "@xyflow/react";
import { useCommonNodeTools } from "@canvas/hooks/useCommonNodeTools";
import { usePreviewTools } from "@canvas/hooks/usePreviewTools";

export function createUpdateSingleNode() {
  return function updateSingleNode(
    nodeId: string,
    updater: (node: Node) => Node,
  ): (nds: Node[]) => Node[] {
    return (nds: Node[]) => {
      const index = nds.findIndex((node) => node.id === nodeId);
      if (index === -1) return nds;
      const updatedNode = updater(nds[index]);
      if (updatedNode === nds[index]) return nds;
      const newNodes = [...nds];
      newNodes[index] = updatedNode;
      return newNodes;
    };
  };
}

export type MediaNodeActionsParams = {
  urls: string[];
  fileTypeLabel: "image" | "video" | "audio" | "file" | undefined;
  previewType: "image" | "video" | "audio";
  nodeName?: string;
};

export function useMediaNodeActions({
  urls,
  fileTypeLabel,
  previewType,
  nodeName,
}: MediaNodeActionsParams) {
  const { handleDownload, isDownloading } = useCommonNodeTools({
    urls,
    fileType: fileTypeLabel,
    nodeName,
  });

  const { isLightboxOpen, setIsLightboxOpen, handleFullscreen } = usePreviewTools({
    urls,
    type: previewType,
  });

  return {
    // download
    handleDownloadTool: handleDownload,
    isDownloadLoading: isDownloading,
    // preview
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreenTool: handleFullscreen,
  };
}

