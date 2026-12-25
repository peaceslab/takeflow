"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  BookOpen,
  Copy,
  ExternalLink,
  Layers,
  Loader2,
  Search,
  Settings2,
  Star,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@canvas/components/ui/dialog";
import { cn } from "@canvas/lib/utils";
import type { PromptItem } from "@canvas/lib/prompt-library/prompt-library";
import { usePromptLibraryStore } from "@canvas/lib/prompt-library/prompt-library-store";
import {
  PROMPT_FILTER_ALL,
  PROMPT_FILTER_FAVORITES,
  usePromptLibrary,
} from "@canvas/hooks/usePromptLibrary";
import { PromptCover, PromptFavoriteButton, useCopyPrompt } from "./PromptLibraryParts";
import { PromptSourceSettings } from "./PromptSourceSettings";

type PromptLibraryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 主操作：节点输入框里是“使用此提示词”，侧边栏里是“插入画布” */
  actionLabel: string;
  onAction: (item: PromptItem) => void;
};

const SETTINGS_VIEW = "__settings";

export function PromptLibraryDialog({ open, onOpenChange, actionLabel, onAction }: PromptLibraryDialogProps) {
  const t = useTranslations("flow.promptLibrary");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        overlayClassName="z-[1300] bg-black/60"
        className="nodrag nopan nowheel z-[1300] flex h-[min(720px,88vh)] w-[min(1080px,94vw)] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border-white/10 bg-[#161616] p-0 text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.6)]"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DialogTitle className="sr-only">{t("title")}</DialogTitle>
        {open ? (
          <PromptLibraryBody
            actionLabel={actionLabel}
            onAction={(item) => {
              onAction(item);
              onOpenChange(false);
            }}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PromptLibraryBody({
  actionLabel,
  onAction,
  onClose,
}: {
  actionLabel: string;
  onAction: (item: PromptItem) => void;
  onClose: () => void;
}) {
  const t = useTranslations("flow.promptLibrary");
  const library = usePromptLibrary(true);
  const favoritesCount = usePromptLibraryStore((state) => state.favorites.length);
  const [view, setView] = useState<string>(PROMPT_FILTER_ALL);
  const [detail, setDetail] = useState<PromptItem | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const allCount = useMemo(
    () => library.statuses.reduce((sum, status) => sum + (status.enabled ? status.count : 0), 0),
    [library.statuses],
  );

  const selectView = (next: string) => {
    setView(next);
    setDetail(null);
    if (next !== SETTINGS_VIEW) library.setFilter(next);
  };

  useEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
  }, []);

  const navItem = (id: string, label: string, count: number | null, icon?: React.ReactNode) => (
    <button
      key={id}
      type="button"
      onClick={() => selectView(id)}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors",
        view === id ? "bg-white/[0.08] text-zinc-100" : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && count > 0 ? <span className="shrink-0 text-xs text-zinc-600">{count}</span> : null}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-[216px] shrink-0 flex-col border-r border-white/[0.06] p-3">
        <div className="flex items-center gap-2 px-2.5 pt-1 pb-4">
          <BookOpen className="size-4 text-zinc-300" strokeWidth={1.75} />
          <span className="text-sm font-medium">{t("title")}</span>
        </div>
        {navItem(PROMPT_FILTER_ALL, t("all"), allCount, <Layers className="size-3.5 shrink-0" />)}
        {navItem(PROMPT_FILTER_FAVORITES, t("favorites"), favoritesCount, <Star className="size-3.5 shrink-0" />)}
        <div className="px-2.5 pt-4 pb-1.5 text-[11px] text-zinc-600">{t("sources")}</div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {library.statuses
            .filter((status) => status.enabled)
            .map((status) =>
              navItem(
                status.source.id,
                status.source.name,
                status.count,
                status.loading ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : null,
              ),
            )}
        </div>
        <div className="border-t border-white/[0.06] pt-2">
          {navItem(SETTINGS_VIEW, t("settings.title"), null, <Settings2 className="size-3.5 shrink-0" />)}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.06] px-5">
          {view === SETTINGS_VIEW ? (
            <span className="flex-1 text-sm text-zinc-200">{t("settings.title")}</span>
          ) : detail ? (
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="flex flex-1 cursor-pointer items-center gap-1.5 text-sm text-zinc-300 hover:text-zinc-100"
            >
              <ArrowLeft className="size-4" />
              {t("back")}
            </button>
          ) : (
            <label className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 focus-within:border-white/25">
              <Search className="size-4 shrink-0 text-zinc-500" />
              <input
                ref={searchRef}
                value={library.keyword}
                onChange={(event) => library.setKeyword(event.target.value)}
                placeholder={t("search")}
                className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
              />
              {library.keyword ? (
                <button
                  type="button"
                  onClick={() => library.setKeyword("")}
                  className="cursor-pointer text-zinc-500 hover:text-zinc-200"
                  aria-label={t("back")}
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </label>
          )}
          {view !== SETTINGS_VIEW && !detail ? (
            <span className="shrink-0 text-xs text-zinc-500">{t("total", { count: library.total })}</span>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label="close"
          >
            <X className="size-4" />
          </button>
        </header>

        {view === SETTINGS_VIEW ? (
          <PromptSourceSettings statuses={library.statuses} onRefresh={library.refresh} />
        ) : detail ? (
          <PromptDetail item={detail} actionLabel={actionLabel} onAction={onAction} />
        ) : (
          <PromptGrid library={library} onOpen={setDetail} />
        )}
      </section>
    </div>
  );
}

function PromptGrid({
  library,
  onOpen,
}: {
  library: ReturnType<typeof usePromptLibrary>;
  onOpen: (item: PromptItem) => void;
}) {
  const t = useTranslations("flow.promptLibrary");
  const sourceNames = useMemo(
    () => new Map(library.statuses.map((status) => [status.source.id, status.source.name])),
    [library.statuses],
  );
  const sentinelRef = useRef<HTMLDivElement>(null);
  const { hasMore, loadMore } = library;

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMore();
    }, { rootMargin: "400px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  if (library.initialLoading) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-sm text-zinc-500">
        <Loader2 className="size-4 animate-spin" />
        {t("loading")}
      </div>
    );
  }
  if (library.allFailed && library.filter !== PROMPT_FILTER_FAVORITES) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-zinc-500">
        {t("allFailed")}
        <button
          type="button"
          onClick={() => void library.refresh()}
          className="cursor-pointer rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.06]"
        >
          {t("retry")}
        </button>
      </div>
    );
  }
  if (library.items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">
        {library.filter === PROMPT_FILTER_FAVORITES && !library.keyword ? t("emptyFavorites") : t("empty")}
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-4">
        {library.items.map((item) => (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(item)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onOpen(item);
            }}
            className="group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.02] text-left outline-none transition-colors hover:border-white/15 hover:bg-white/[0.04] focus-visible:border-white/30"
          >
            <PromptCover src={item.coverUrl} alt={item.title} className="aspect-[4/3] w-full" />
            <div className="flex flex-col gap-1 p-3">
              <div className="truncate text-[13px] font-medium text-zinc-100">{item.title}</div>
              <p className="line-clamp-2 text-xs leading-[18px] text-zinc-500">{item.description || item.prompt}</p>
              <div className="mt-1 truncate text-[11px] text-zinc-600">{sourceNames.get(item.sourceId) ?? item.sourceId}</div>
            </div>
            <PromptFavoriteButton
              item={item}
              className="absolute top-2 right-2 bg-black/50 backdrop-blur-sm opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-pressed:opacity-100"
            />
          </div>
        ))}
      </div>
      {library.hasMore ? <div ref={sentinelRef} className="h-10" /> : null}
    </div>
  );
}

function PromptDetail({
  item,
  actionLabel,
  onAction,
}: {
  item: PromptItem;
  actionLabel: string;
  onAction: (item: PromptItem) => void;
}) {
  const t = useTranslations("flow.promptLibrary");
  const copyPrompt = useCopyPrompt();
  const meta = [item.author, item.imageModel, item.createdAt.slice(0, 10)].filter(Boolean).join(" · ");
  return (
    <div className="flex min-h-0 flex-1 gap-6 overflow-hidden p-6">
      <div className="flex w-[42%] shrink-0 items-start justify-center overflow-hidden">
        <PromptCover src={item.coverUrl} alt={item.title} className="max-h-full w-full rounded-xl object-contain" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h3 className="text-base font-medium text-zinc-100">{item.title}</h3>
          {meta ? <div className="mt-1 text-xs text-zinc-500">{meta}</div> : null}
        </div>
        {item.description ? <p className="text-[13px] leading-5 text-zinc-400">{item.description}</p> : null}
        <pre className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-black/30 p-4 font-sans text-[13px] leading-6 whitespace-pre-wrap break-words text-zinc-200">
          {item.prompt}
        </pre>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onAction(item)}
            className="h-9 cursor-pointer rounded-lg bg-zinc-100 px-4 text-sm font-medium text-zinc-900 transition-colors hover:bg-white"
          >
            {actionLabel}
          </button>
          <button
            type="button"
            onClick={() => void copyPrompt(item.prompt)}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 px-3 text-sm text-zinc-200 hover:bg-white/[0.06]"
          >
            <Copy className="size-3.5" />
            {t("copy")}
          </button>
          <PromptFavoriteButton item={item} className="size-9 rounded-lg border border-white/10" />
          {item.sourceUrl ? (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="ml-auto flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-200"
            >
              {t("viewSource")}
              <ExternalLink className="size-3" />
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
