"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconClose, IconHistory, IconInbox, IconMusic, IconPlay } from "@/components/icons";
import { Button } from "@canvas/components/ui/button";
import { Skeleton } from "@canvas/components/ui/skeleton";
import { Empty, EmptyDescription, EmptyMedia } from "@canvas/components/ui/empty";
import { AssetGridCover } from "@canvas/components/assets/AssetGridCover";
import { GenerationHistoryDetailDialog } from "@canvas/components/history/GenerationHistoryDetailDialog";
import { useGenerationHistory } from "@canvas/hooks/api/useGenerationHistory";
import { ASSET_DRAG_MIME, assetDragPayload } from "@canvas/lib/flow/asset-dnd";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { calculateNodeDimensionsByAspectRatio } from "@canvas/lib/flow/node-utils";
import { cn } from "@canvas/lib/utils";
import type { Asset, AssetFileType } from "@canvas/types/asset";

/**
 * drag：画布侧栏，卡片可拖到画布；pick：点选一条作为附件；page：首页整页浏览。
 */
export type GenerationHistoryVariant = "drag" | "pick" | "page";

type TypeFilter = "all" | AssetFileType;
type CanvasScope = "current" | "all";

/** 生成历史只包含生成出来的素材，筛选项固定为这几类（不含资产库的 `file`）。 */
const TYPE_FILTERS = ["all", "image", "video", "audio"] as const satisfies readonly TypeFilter[];

const GRID_CLASS: Record<GenerationHistoryVariant, string> = {
  drag: "grid-cols-3",
  pick: "grid-cols-4",
  page: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6",
};

function ratioOf(asset: Asset) {
  if (asset.width && asset.height) return asset.width / asset.height;
  const [w, h] = (asset.aspect_ratio ?? "").split(":").map(Number);
  return w > 0 && h > 0 ? w / h : null;
}

export function GenerationHistoryBrowser({
  variant,
  currentProjectId,
  onPick,
  onClose,
  scrollAreaHeightPx,
  className,
  embedded = false,
  lockedFileType,
}: {
  variant: GenerationHistoryVariant;
  /** 当前画布；有值时默认只看这个画布，可切到全部画布 */
  currentProjectId?: string;
  onPick?: (asset: Asset) => void;
  onClose?: () => void;
  scrollAreaHeightPx?: number;
  className?: string;
  /** 嵌在资产页里时，标题和说明由外层提供 */
  embedded?: boolean;
  /** 锁定类型后不再显示类型筛选，例如主体只从图片里挑 */
  lockedFileType?: AssetFileType;
}) {
  const t = useTranslations("flow.history");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(lockedFileType ?? "all");
  const [canvasScope, setCanvasScope] = useState<CanvasScope>(currentProjectId ? "current" : "all");
  const [detail, setDetail] = useState<Asset | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const dragPreviewRef = useRef<HTMLDivElement>(null);

  const projectId = canvasScope === "current" ? currentProjectId : undefined;
  const activeType = lockedFileType ?? typeFilter;
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isPending } = useGenerationHistory({
    fileType: activeType === "all" ? undefined : activeType,
    projectId,
  });
  const items = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);
  const counts = data?.pages[0]?.counts;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage();
      },
      { root: variant === "page" ? null : scrollRef.current, rootMargin: "200px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, variant]);

  const handleDragStart = useCallback(
    (event: React.DragEvent<HTMLElement>, asset: Asset) => {
      event.dataTransfer.setData(ASSET_DRAG_MIME, JSON.stringify(assetDragPayload(asset)));
      event.dataTransfer.setData("text/plain", asset.oss_url);
      event.dataTransfer.effectAllowed = "copy";
      const preview = dragPreviewRef.current;
      if (!preview) return;
      const ratio = ratioOf(asset);
      const size = ratio
        ? calculateNodeDimensionsByAspectRatio(ratio, NODE_DEFAULT_HEIGHT)
        : { width: NODE_DEFAULT_WIDTH, height: NODE_DEFAULT_HEIGHT };
      preview.style.width = `${size.width}px`;
      preview.style.height = `${size.height}px`;
      void preview.offsetWidth;
      event.dataTransfer.setDragImage(preview, size.width / 2, size.height / 2);
    },
    [],
  );

  const hint =
    variant === "drag"
      ? t("dragHint")
      : variant === "pick"
        ? lockedFileType === "image"
          ? t("pickImageHint")
          : t("pickHint")
        : t("pageHint");
  const emptyText = projectId ? t("emptyCurrent") : t("empty");

  const filters = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {lockedFileType ? null : (
      <div className="flex items-center gap-1 rounded-full bg-muted/45 p-1">
        {TYPE_FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            className={cn(
              "rounded-full px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground",
              typeFilter === value && "bg-accent text-accent-foreground",
            )}
            onClick={() => setTypeFilter(value)}
          >
            {t(`type.${value}`)}
            {counts ? <span className="ml-1 opacity-60">{counts[value]}</span> : null}
          </button>
        ))}
      </div>
      )}
      {currentProjectId ? (
        <div className="flex items-center gap-1 rounded-full bg-muted/45 p-1">
          {(["current", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={cn(
                "rounded-full px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground",
                canvasScope === value && "bg-accent text-accent-foreground",
              )}
              onClick={() => setCanvasScope(value)}
            >
              {value === "current" ? t("currentCanvas") : t("allCanvases")}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );

  const grid = isPending ? (
    <div className={cn("grid gap-3", GRID_CLASS[variant])}>
      {Array.from({ length: 6 }).map((_, index) => (
        <Skeleton key={index} className="aspect-square w-full rounded-xl" />
      ))}
    </div>
  ) : items.length === 0 ? (
    <Empty className="h-full min-h-48 border-none">
      <EmptyMedia variant="icon">
        <IconInbox className="size-5 text-muted-foreground" />
      </EmptyMedia>
      <EmptyDescription>{emptyText}</EmptyDescription>
    </Empty>
  ) : (
    <div className={cn("grid gap-3", GRID_CLASS[variant])}>
      {items.map((asset) => (
        <HistoryCard
          key={asset.id}
          asset={asset}
          draggable={variant === "drag"}
          onDragStart={handleDragStart}
          onOpen={() => (variant === "pick" ? onPick?.(asset) : setDetail(asset))}
          actionLabel={variant === "pick" ? t("pick") : t("details")}
        />
      ))}
    </div>
  );

  const detailDialog = (
    <GenerationHistoryDetailDialog
      asset={detail}
      onOpenChange={(open) => !open && setDetail(null)}
      onDragStart={variant === "drag" ? handleDragStart : undefined}
    />
  );

  if (variant === "page") {
    return (
      <div className={cn(embedded ? "" : "tf-scroll flex h-full flex-1 flex-col overflow-y-auto", className)}>
        <div className={cn("space-y-5", embedded ? "" : "px-6 py-6")}>
          {embedded ? null : (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-medium text-zinc-100">{t("pageTitle")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
            </div>
          </div>
          )}
          {filters}
          {grid}
          {isFetchingNextPage ? <Skeleton className="h-24 w-full rounded-xl" /> : null}
          <div ref={loadMoreRef} className="h-1 w-full" />
        </div>
        {detailDialog}
      </div>
    );
  }

  return (
    <>
      {variant === "drag" ? (
        <div
          ref={dragPreviewRef}
          className="fixed -left-[2500px] -top-[2500px] rounded-lg border-2 border-white/20 bg-background"
        />
      ) : null}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border shadow-xl",
          className,
        )}
        style={{
          background:
            "linear-gradient(138deg, #27272A 2.3%, #1D1D20 25.74%, #221C1C 43.69%, #1D1D21 59.74%, #212A2C 87.95%)",
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2 text-base font-semibold">
            <IconHistory className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{t("title")}</span>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-xs text-muted-foreground">{hint}</span>
            {onClose ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={t("close")}
                onClick={onClose}
              >
                <IconClose className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 border-b border-border/60 px-5 py-3">{filters}</div>
        <div
          ref={scrollRef}
          className="min-h-0 overflow-y-auto overscroll-y-contain px-5 py-4"
          style={{ height: scrollAreaHeightPx ?? 360 }}
        >
          {grid}
          {isFetchingNextPage ? <Skeleton className="mt-3 h-16 w-full rounded-xl" /> : null}
          <div ref={loadMoreRef} className="h-1 w-full" />
        </div>
      </div>
      {detailDialog}
    </>
  );
}

function HistoryCard({
  asset,
  draggable,
  onDragStart,
  onOpen,
  actionLabel,
}: {
  asset: Asset;
  draggable: boolean;
  onDragStart: (event: React.DragEvent<HTMLElement>, asset: Asset) => void;
  onOpen: () => void;
  actionLabel: string;
}) {
  const t = useTranslations("flow.history");
  const chips = [asset.model_name, asset.aspect_ratio, asset.resolution].filter(Boolean);
  const duration = asset.generation_params?.duration;
  return (
    <button
      type="button"
      title={actionLabel}
      className={cn(
        "group/card relative aspect-square w-full overflow-hidden rounded-xl border border-border/60 bg-muted/30 text-left",
        draggable && "cursor-grab active:cursor-grabbing",
      )}
      draggable={draggable}
      onDragStart={draggable ? (event) => onDragStart(event, asset) : undefined}
      onClick={onOpen}
    >
      <div className="pointer-events-none absolute inset-0">
        <AssetGridCover
          ossUrl={asset.oss_url}
          fileType={asset.file_type}
          alt={asset.prompt || asset.file_name}
          width={asset.width}
          height={asset.height}
          sizes="200px"
        />
      </div>
      {asset.file_type === "video" || asset.file_type === "audio" ? (
        <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          {asset.file_type === "video" ? <IconPlay className="size-3" /> : <IconMusic className="size-3" />}
          {duration ? t("durationValue", { seconds: duration }) : null}
        </span>
      ) : null}
      <div className="absolute inset-x-0 bottom-0 translate-y-1 bg-linear-to-t from-black/85 via-black/55 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition-all group-hover/card:translate-y-0 group-hover/card:opacity-100 group-focus-visible/card:opacity-100">
        <p className="line-clamp-2 text-[11px] leading-snug text-white/90">{asset.prompt || t("noPrompt")}</p>
        {chips.length ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {chips.map((chip) => (
              <span key={chip} className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-white/80">
                {chip}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </button>
  );
}
