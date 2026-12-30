"use client";

import { useTranslations } from "next-intl";

import { useRef, useState } from "react";
import { FolderOpen, Loader2, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { attachmentAccept } from "@/lib/attachments";
import { Button } from "@canvas/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import { AssetLibraryPicker } from "@canvas/components/assets/AssetLibraryPicker";
import { isUploadableAsAsset } from "@canvas/lib/assets/assetUpload";
import type { Asset } from "@canvas/types/asset";
import { cn } from "@canvas/lib/utils";

export { uploadLocalFileAsAsset } from "@canvas/lib/assets/assetUpload";

export function AgentAttachmentMenu({
  disabled,
  onUploadFile,
  onSelectAsset,
}: {
  disabled?: boolean;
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
        if (!isUploadableAsAsset(file)) {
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
        accept={attachmentAccept("agent")}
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

      <AssetLibraryPicker
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        onPick={onSelectAsset}
      />
    </>
  );
}
