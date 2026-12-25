"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageOff, Star } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@canvas/lib/utils";
import type { PromptItem } from "@canvas/lib/prompt-library/prompt-library";
import { usePromptLibraryStore } from "@canvas/lib/prompt-library/prompt-library-store";
import { useIsPromptFavorite } from "@canvas/hooks/usePromptLibrary";

export function PromptCover({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <div className={cn("flex items-center justify-center bg-white/[0.04] text-zinc-600", className)}>
        <ImageOff className="size-5" strokeWidth={1.5} aria-hidden />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailedSrc(src)}
      className={cn("bg-white/[0.04] object-cover", className)}
    />
  );
}

export function PromptFavoriteButton({ item, className }: { item: PromptItem; className?: string }) {
  const t = useTranslations("flow.promptLibrary");
  const isFavorite = useIsPromptFavorite(item.id);
  const toggleFavorite = usePromptLibraryStore((state) => state.toggleFavorite);
  const label = isFavorite ? t("unfavorite") : t("favorite");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={isFavorite}
      onClick={(event) => {
        event.stopPropagation();
        toggleFavorite(item);
      }}
      className={cn(
        "flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors",
        isFavorite ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-100",
        className,
      )}
    >
      <Star className="size-4" strokeWidth={1.75} fill={isFavorite ? "currentColor" : "none"} />
    </button>
  );
}

export function useCopyPrompt() {
  const t = useTranslations("flow.promptLibrary");
  return useCallback(
    async (prompt: string) => {
      try {
        await navigator.clipboard.writeText(prompt);
        toast.success(t("copied"));
      } catch {
        toast.error(t("copyFailed"));
      }
    },
    [t],
  );
}

export function formatPromptTime(timestamp: number) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}
