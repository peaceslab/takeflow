"use client";

import { useMemo } from "react";

import { IconFile, IconImage, IconVideo, IconWave } from "@/components/icons";
import { attachmentKindLabel } from "@/lib/attachments";
import { useAssets } from "@canvas/hooks/api/useAssets";
import { assetAttachmentKind } from "@canvas/lib/assets/assetAttachment";
import {
  ASSET_LIBRARY_PAGE_SIZE,
  assetDisplayName,
  matchesAssetQuery,
} from "./AssetLibraryPicker";
import type { Asset } from "@canvas/types/asset";

/** `@` 引用素材的候选列表：和资产库同一个数据源，本地按关键词过滤。 */
export function useAssetMentions(query: string, enabled: boolean) {
  const { data, isPending } = useAssets(undefined, 1, ASSET_LIBRARY_PAGE_SIZE, enabled);
  const items = useMemo(
    () => (data?.data ?? []).filter((asset) => matchesAssetQuery(asset, query)),
    [data, query],
  );
  return { items, isPending };
}

/** 资产库在 `@` 浮窗里的列表项，键盘上下选中的那项高亮。 */
export function AssetMentionItems({
  items,
  activeIndex,
  onPick,
  onHoverIndex,
}: {
  items: Asset[];
  activeIndex: number;
  onPick: (asset: Asset) => void;
  onHoverIndex?: (index: number) => void;
}) {
  return (
    <>
      {items.map((asset, index) => {
        const kind = assetAttachmentKind(asset);
        const Icon =
          kind === "image"
            ? IconImage
            : kind === "video"
              ? IconVideo
              : kind === "audio"
                ? IconWave
                : IconFile;
        return (
          <button
            key={asset.id}
            type="button"
            data-menu-active={index === activeIndex ? "true" : undefined}
            onMouseEnter={() => onHoverIndex?.(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(asset)}
            className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-white/8 ${
              index === activeIndex ? "bg-white/10" : ""
            }`}
          >
            <Icon className="size-3.5 shrink-0 text-zinc-300" />
            <span className="truncate text-sm text-zinc-100">{assetDisplayName(asset)}</span>
            <span className="ml-auto shrink-0 text-xs text-zinc-500">
              {attachmentKindLabel(kind)}
            </span>
          </button>
        );
      })}
    </>
  );
}
