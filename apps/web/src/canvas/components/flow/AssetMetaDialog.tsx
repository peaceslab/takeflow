"use client";

import { useMemo } from "react";
import { SubjectEditorDialog } from "@canvas/components/subjects/SubjectEditorDialog";

type AssetPreviewType = "image" | "video" | "audio";

interface AssetMetaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assetId?: string;
  previewUrl?: string;
  previewType: AssetPreviewType;
}

export function AssetMetaDialog({
  open,
  onOpenChange,
  assetId,
  previewUrl,
  previewType,
}: AssetMetaDialogProps) {
  const initialImages = useMemo(
    () =>
      previewType === "image" && previewUrl
        ? [{ id: assetId || previewUrl, url: previewUrl, fileName: "image" }]
        : undefined,
    [assetId, previewType, previewUrl],
  );
  const initialAudio = useMemo(
    () =>
      previewType === "audio" && previewUrl
        ? { url: previewUrl, fileName: "audio" }
        : undefined,
    [previewType, previewUrl],
  );
  const initialVideo = useMemo(
    () =>
      previewType === "video" && previewUrl
        ? { url: previewUrl, fileName: "video" }
        : undefined,
    [previewType, previewUrl],
  );

  return (
    <SubjectEditorDialog
      open={open}
      onOpenChange={onOpenChange}
      initialImages={initialImages}
      initialAudio={initialAudio}
      initialVideo={initialVideo}
      initialCategory={previewType === "image" ? undefined : previewType}
    />
  );
}
