"use client";

import { useMemo, useState } from "react";

import { IconSearch } from "@/components/icons";
import { attachmentKindLabel } from "@/lib/attachments";
import { AssetGridCover } from "@canvas/components/assets/AssetGridCover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { VisuallyHidden } from "@canvas/components/ui/visually-hidden";
import { useAssets } from "@canvas/hooks/api/useAssets";
import { assetAttachmentKind } from "@canvas/lib/assets/assetAttachment";
import { cn } from "@canvas/lib/utils";
import type { Asset, AssetFileType } from "@canvas/types/asset";

/** 一次拉一页，本地再按类型和关键词过滤；资产库在本地版就是全部素材。 */
export const ASSET_LIBRARY_PAGE_SIZE = 100;

type AssetTypeFilter = "all" | AssetFileType;

const TYPE_FILTERS: Array<{ id: AssetTypeFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "file", label: "文件" },
];

export function assetDisplayName(asset: Asset) {
  return asset.title || asset.file_name;
}

export function matchesAssetQuery(asset: Asset, query: string) {
  if (!query) return true;
  const keyword = query.toLowerCase();
  return `${asset.title || ""} ${asset.file_name}`.toLowerCase().includes(keyword);
}

/** 资产库选择器：点一条素材引用到 Agent 对话里。 */
export function AssetLibraryPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (asset: Asset) => void;
}) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<AssetTypeFilter>("all");
  const { data, isPending } = useAssets(undefined, 1, ASSET_LIBRARY_PAGE_SIZE, open);

  const items = useMemo(
    () =>
      (data?.data ?? []).filter((asset) => {
        if (typeFilter !== "all" && asset.file_type !== typeFilter) return false;
        return matchesAssetQuery(asset, query);
      }),
    [data, query, typeFilter],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-full max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <VisuallyHidden>
          <DialogTitle>资产库</DialogTitle>
          <DialogDescription>选一条素材引用到对话里</DialogDescription>
        </VisuallyHidden>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-3 pr-12">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索素材"
              className="h-8 w-52 rounded-full border border-border bg-background pl-8 pr-3 text-xs text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="flex items-center gap-1">
            {TYPE_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTypeFilter(item.id)}
                className={cn(
                  "h-7 rounded-full px-3 text-xs transition-colors",
                  typeFilter === item.id
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="tf-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {isPending ? (
            <p className="py-10 text-center text-sm text-muted-foreground">正在读取资产库…</p>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {!data?.data?.length ? "资产库还是空的，先上传一个文件" : "没有匹配的素材"}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {items.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => {
                    onPick(asset);
                    onOpenChange(false);
                  }}
                  title={assetDisplayName(asset)}
                  className="group overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-foreground/30"
                >
                  <div className="relative aspect-square w-full overflow-hidden bg-muted">
                    <AssetGridCover
                      ossUrl={asset.oss_url}
                      fileType={asset.file_type}
                      alt={assetDisplayName(asset)}
                    />
                  </div>
                  <div className="px-2 py-1.5">
                    <p className="truncate text-xs text-foreground">{assetDisplayName(asset)}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {attachmentKindLabel(assetAttachmentKind(asset))}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
