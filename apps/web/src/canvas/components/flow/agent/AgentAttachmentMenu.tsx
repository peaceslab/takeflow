"use client";

import { useTranslations } from "next-intl";

import { useRef, useState } from "react";
import { FolderOpen, Loader2, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@canvas/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { VisuallyHidden } from "@canvas/components/ui/visually-hidden";
import { GenerationHistoryBrowser } from "@canvas/components/history/GenerationHistoryBrowser";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { createAsset } from "@canvas/lib/api/assets";
import type { Asset } from "@canvas/types/asset";
import { cn } from "@canvas/lib/utils";

async function getImageDimensions(
  file: File,
): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("image/")) return null;
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export async function uploadLocalFileAsAsset(
  file: File,
  projectId: string | null | undefined,
): Promise<{
  assetId: string;
  previewUrl: string;
  width?: number;
  height?: number;
}> {
  const { url, headers, publicUrl } = await getOssUploadUrl(file.name, file.type);
  await uploadToOss(file, url, headers);

  let dimensions: { width: number; height: number } | null = null;
  try {
    dimensions = await getImageDimensions(file);
  } catch {
    dimensions = null;
  }

  const asset = await createAsset({
    file_name: file.name,
    oss_url: publicUrl,
    file_size: file.size,
    file_type: file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("video/")
        ? "video"
        : file.type.startsWith("audio/")
          ? "audio"
          : "other",
    project_id: projectId && projectId !== "new" ? projectId : undefined,
    width: dimensions?.width,
    height: dimensions?.height,
    source_node_type: "uploadNode",
  });

  return {
    assetId: asset.id,
    previewUrl: publicUrl,
    width: dimensions?.width,
    height: dimensions?.height,
  };
}

export function AgentAttachmentMenu({
  disabled,
  projectId,
  onUploadFile,
  onSelectAsset,
}: {
  disabled?: boolean;
  projectId?: string | null;
  onUploadFile: (file: File) => Promise<void> | void;
  onSelectAsset: (asset: Asset) => void;
}) {
  const t = useTranslations("flow");
  const inputRef = useRef<HTMLInputElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length || disabled) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (
          !file.type.startsWith("image/") &&
          !file.type.startsWith("video/") &&
          !file.type.startsWith("audio/")
        ) {
          toast.error(t("attachment.unsupported", { name: file.name }));
          continue;
        }
        await onUploadFile(file);
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        className="hidden"
        multiple
        onChange={(e) => void handleFiles(e.target.files)}
      />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={cn("size-8 rounded-full", disabled && "opacity-40")}
            disabled={disabled || uploading}
            aria-label={t("attachment.add")}
          >
            {uploading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plus className="size-4" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <DropdownMenuItem
            disabled={disabled || uploading}
            onSelect={() => inputRef.current?.click()}
          >
            <Upload className="size-4" />
            {t("attachment.local")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={disabled || uploading}
            onSelect={() => setLibraryOpen(true)}
          >
            <FolderOpen className="size-4" />
            {t("attachment.library")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
        <DialogContent
          hideCloseButton
          className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden border-none bg-transparent p-0 shadow-none sm:max-w-3xl"
        >
          <VisuallyHidden>
            <DialogTitle>{t("attachment.pickTitle")}</DialogTitle>
            <DialogDescription>{t("attachment.pickBody")}</DialogDescription>
          </VisuallyHidden>
          {libraryOpen ? (
            <GenerationHistoryBrowser
              variant="pick"
              currentProjectId={projectId && projectId !== "new" ? projectId : undefined}
              onClose={() => setLibraryOpen(false)}
              scrollAreaHeightPx={340}
              className="min-h-0 flex-1"
              onPick={(asset) => {
                onSelectAsset(asset);
                setLibraryOpen(false);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
