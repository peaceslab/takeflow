"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { ImageIcon, Loader2 } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { cn } from "@canvas/lib/utils";
import {
  WORKFLOW_SNIPPET_DRAG_MIME,
  type WorkflowSnippetDragPayload,
} from "@canvas/lib/flow/workflow-snippet-dnd";
import type { WorkflowSnippetListItem } from "@canvas/types/workflowSnippet";

export type WorkflowSnippetCardProps = {
  item: WorkflowSnippetListItem;
  className?: string;
  onInsertToCanvas?: (snippetId: string) => void | Promise<void>;
  isInserting?: boolean;
  /** 正在插入其它卡片时禁用本卡插入，防重复提交 */
  insertDisabled?: boolean;
};

export function WorkflowSnippetCard({
  item,
  className,
  onInsertToCanvas,
  isInserting = false,
  insertDisabled = false,
}: WorkflowSnippetCardProps) {
  const t = useTranslations("workflow");
  const hasCover = Boolean(item.cover_url?.trim());
  const canInsert = Boolean(onInsertToCanvas);
  const btnDisabled = !canInsert || isInserting || insertDisabled;
  const dragAllowed = canInsert && !isInserting && !insertDisabled;
  /** 其它项插入中：覆盖层常显，避免用户不知按钮不可用 */
  const showApplyOverlayAlways = canInsert && (isInserting || insertDisabled);

  const dragPreviewRef = useRef<HTMLDivElement>(null);

  return (
    <>
      {/* 拖拽预览（预挂载隐藏，setDragImage 用；与 AssetLibraryPanel 同策略） */}
      <div
        ref={dragPreviewRef}
        className="pointer-events-none fixed -left-[2500px] -top-[2500px] z-0"
        aria-hidden
      >
        <div className="relative size-[140px] overflow-hidden rounded-[10px] bg-muted opacity-90 shadow-lg">
          {hasCover ? (
            <img
              src={item.cover_url!}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
              <ImageIcon className="h-10 w-10 opacity-40" aria-hidden />
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 via-black/25 to-transparent px-2 pb-1.5 pt-8">
            <p
              className="truncate text-left text-xs font-medium leading-tight text-white drop-shadow-sm"
              title={item.name}
            >
              {item.name}
            </p>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "group relative overflow-hidden rounded-lg border border-border/60 bg-card text-left shadow-sm transition-shadow hover:shadow-md",
          className,
        )}
      >
        <div
          className={cn(
            "relative aspect-square w-full shrink-0 bg-muted",
            dragAllowed && "cursor-grab active:cursor-grabbing",
          )}
          draggable={dragAllowed}
          onDragStart={(e) => {
            if (!dragAllowed) {
              e.preventDefault();
              return;
            }
            const payload: WorkflowSnippetDragPayload = { snippetId: item.id };
            e.dataTransfer.setData(
              WORKFLOW_SNIPPET_DRAG_MIME,
              JSON.stringify(payload),
            );
            e.dataTransfer.setData("text/plain", item.id);
            e.dataTransfer.effectAllowed = "copy";
            const preview = dragPreviewRef.current;
            if (preview) {
              void preview.offsetWidth;
              e.dataTransfer.setDragImage(preview, 70, 70);
            }
          }}
        >
          {hasCover ? (
            <img
              src={item.cover_url!}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
              <ImageIcon className="h-10 w-10 opacity-40" aria-hidden />
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-linear-to-t from-black/70 via-black/30 to-transparent px-2 pb-2 pt-10">
            <p
              className="line-clamp-2 text-left text-sm font-medium leading-snug text-white drop-shadow-sm"
              title={item.name}
            >
              {item.name}
            </p>
          </div>

          {canInsert ? (
            <div
              className={cn(
                "absolute inset-0 z-20 flex items-center justify-center transition-opacity duration-200",
                showApplyOverlayAlways
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100",
              )}
            >
              <div
                className={cn(
                  "flex items-center justify-center rounded-md p-1",
                  showApplyOverlayAlways ? "bg-black/35" : "bg-black/45",
                )}
              >
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className={cn(
                    "min-w-16 shadow-md",
                    btnDisabled && !isInserting && insertDisabled
                      ? "opacity-60"
                      : "",
                  )}
                  disabled={btnDisabled}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void onInsertToCanvas?.(item.id);
                  }}
                >
                  {isInserting ? (
                    <>
                      <Loader2
                        className="mr-2 h-4 w-4 animate-spin"
                        aria-hidden
                      />
                      {t("applying")}
                    </>
                  ) : (
                    t("apply")
                  )}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
