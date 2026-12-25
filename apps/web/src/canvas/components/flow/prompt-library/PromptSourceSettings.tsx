"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ExternalLink, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@canvas/components/ui/switch";
import { cn } from "@canvas/lib/utils";
import { deletePromptSourceCache } from "@canvas/lib/prompt-library/prompt-library";
import { usePromptLibraryStore } from "@canvas/lib/prompt-library/prompt-library-store";
import type { PromptSourceStatus } from "@canvas/hooks/usePromptLibrary";
import { formatPromptTime } from "./PromptLibraryParts";

type PromptSourceSettingsProps = {
  statuses: PromptSourceStatus[];
  onRefresh: (sourceId?: string) => Promise<{ success: number; failed: number }>;
};

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const inputClass =
  "h-9 min-w-0 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-white/25";

export function PromptSourceSettings({ statuses, onRefresh }: PromptSourceSettingsProps) {
  const t = useTranslations("flow.promptLibrary.settings");
  const setSourceEnabled = usePromptLibraryStore((state) => state.setSourceEnabled);
  const addCustomSource = usePromptLibraryStore((state) => state.addCustomSource);
  const removeCustomSource = usePromptLibraryStore((state) => state.removeCustomSource);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [isRefreshing, startRefresh] = useTransition();

  const refreshAll = () =>
    startRefresh(async () => {
      const { success, failed } = await onRefresh();
      if (failed) toast.error(t("refreshPartial", { success, failed }));
      else toast.success(t("refreshDone", { success }));
    });

  const submit = () => {
    if (!isHttpUrl(url.trim())) {
      toast.error(t("invalidUrl"));
      return;
    }
    addCustomSource(name.trim() || new URL(url.trim()).hostname, url);
    setName("");
    setUrl("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
      <div className="flex items-start justify-between gap-4">
        <p className="text-xs leading-5 text-zinc-500">{t("hint")}</p>
        <button
          type="button"
          onClick={refreshAll}
          disabled={isRefreshing}
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs text-zinc-200 transition-colors hover:bg-white/[0.06] disabled:opacity-50"
        >
          {isRefreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {isRefreshing ? t("refreshing") : t("refreshAll")}
        </button>
      </div>

      <ul className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.08]">
        {statuses.map(({ source, enabled, count, fetchedAt, loading, error }) => (
          <li key={source.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm text-zinc-100">{source.name}</span>
                <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-px text-[10px] text-zinc-500">
                  {source.builtIn ? t("builtIn") : t("custom")}
                </span>
                {source.homepage ? (
                  <a
                    href={source.homepage}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-zinc-600 hover:text-zinc-300"
                    aria-label={source.homepage}
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                ) : null}
              </div>
              <div className={cn("mt-0.5 truncate text-xs", error ? "text-red-400/80" : "text-zinc-500")}>
                {loading ? (
                  <Loader2 className="inline size-3 animate-spin" />
                ) : error ? (
                  error
                ) : enabled && fetchedAt ? (
                  `${t("count", { count })} · ${t("updatedAt", { time: formatPromptTime(fetchedAt) })}`
                ) : (
                  t("never")
                )}
              </div>
            </div>
            {enabled ? (
              <button
                type="button"
                title={t("refreshAll")}
                aria-label={t("refreshAll")}
                disabled={loading}
                onClick={() => void onRefresh(source.id)}
                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-40"
              >
                <RefreshCw className="size-3.5" />
              </button>
            ) : null}
            {!source.builtIn ? (
              <button
                type="button"
                title={t("remove")}
                aria-label={t("remove")}
                onClick={() => {
                  removeCustomSource(source.id);
                  void deletePromptSourceCache(source.id);
                }}
                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.06] hover:text-red-300"
              >
                <Trash2 className="size-3.5" />
              </button>
            ) : null}
            <Switch
              checked={enabled}
              onCheckedChange={(next) => setSourceEnabled(source.id, next)}
              className="data-[state=checked]:bg-zinc-200 data-[state=unchecked]:bg-white/15"
            />
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2">
        <div className="text-xs text-zinc-400">{t("addTitle")}</div>
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("namePlaceholder")}
            className={cn(inputClass, "w-36")}
          />
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submit();
            }}
            placeholder={t("urlPlaceholder")}
            className={cn(inputClass, "flex-1")}
          />
          <button
            type="button"
            onClick={submit}
            disabled={!url.trim()}
            className="h-9 shrink-0 cursor-pointer rounded-lg bg-zinc-100 px-4 text-sm font-medium text-zinc-900 transition-colors hover:bg-white disabled:opacity-40"
          >
            {t("add")}
          </button>
        </div>
      </div>
    </div>
  );
}
