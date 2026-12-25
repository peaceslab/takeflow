"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useTranslations } from "next-intl";
import { Maximize2 } from "lucide-react";
import { cn } from "@canvas/lib/utils";
import type { PromptItem } from "@canvas/lib/prompt-library/prompt-library";
import { usePromptLibrary } from "@canvas/hooks/usePromptLibrary";
import { PromptCover } from "@canvas/components/flow/prompt-library/PromptLibraryParts";

export type PromptLibrarySlashMenuHandle = {
  move: (delta: 1 | -1) => void;
  selectCurrent: () => void;
};

type PromptLibrarySlashMenuProps = {
  ref?: Ref<PromptLibrarySlashMenuHandle>;
  /** 输入框里 / 之后的关键词 */
  query: string;
  onSelect: (item: PromptItem) => void;
  onBrowseAll: () => void;
  onListWheel?: (event: React.WheelEvent<HTMLDivElement>) => void;
};

/** 输入 / 时弹出的提示词库：关键词跟随输入实时过滤，方向键 + 回车选用 */
export function PromptLibrarySlashMenu({
  ref,
  query,
  onSelect,
  onBrowseAll,
  onListWheel,
}: PromptLibrarySlashMenuProps) {
  const t = useTranslations("flow.promptLibrary");
  const library = usePromptLibrary(true);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [keyboardCursor, setKeyboardCursor] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const keyword = query.trim();
  if (library.keyword !== keyword) {
    library.setKeyword(keyword);
    setSelectedIndex(0);
    setKeyboardCursor(false);
  }

  const { items } = library;
  const current = items[Math.min(selectedIndex, items.length - 1)];

  useImperativeHandle(
    ref,
    () => ({
      move: (delta) => {
        if (items.length === 0) return;
        setKeyboardCursor(true);
        setSelectedIndex((index) => (index + delta + items.length) % items.length);
      },
      selectCurrent: () => {
        if (current) onSelect(current);
      },
    }),
    [items.length, current, onSelect],
  );

  useEffect(() => {
    if (!keyboardCursor) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-prompt-index="${selectedIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [keyboardCursor, selectedIndex]);

  let status: string | null = null;
  if (library.initialLoading) status = t("loading");
  else if (library.allFailed) status = t("allFailed");
  else if (items.length === 0) status = t("empty");

  return (
    <div className="flex w-[26rem] min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <span className="text-xs font-medium text-foreground">
          {t("title")}
          {library.total > 0 ? (
            <span className="ml-2 font-normal text-muted-foreground">
              {t("total", { count: library.total })}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          onClick={onBrowseAll}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <Maximize2 className="size-3" />
          {t("browseAll")}
        </button>
      </div>
      <div
        ref={listRef}
        onWheel={onListWheel}
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-1 nowheel nopan"
      >
        {status ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{status}</p>
        ) : (
          <>
            {items.map((item, index) => (
              <button
                key={item.id}
                type="button"
                data-prompt-index={index}
                onMouseEnter={() => {
                  setKeyboardCursor(false);
                  setSelectedIndex(index);
                }}
                onClick={() => onSelect(item)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none transition-colors",
                  item === current && "bg-accent",
                )}
              >
                <PromptCover
                  src={item.coverUrl}
                  alt=""
                  className="size-10 shrink-0 rounded"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground">
                    {item.title}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {item.prompt}
                  </span>
                </span>
              </button>
            ))}
            {library.hasMore ? (
              <button
                type="button"
                onClick={library.loadMore}
                className="w-full rounded-md py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                {t("loadMore")}
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
