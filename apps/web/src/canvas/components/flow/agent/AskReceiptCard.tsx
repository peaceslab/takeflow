"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@canvas/lib/utils";

export const ASK_RECEIPT_SCHEMA_VERSION = "ask_receipt_1" as const;

export type AskReceiptEntry = {
  intentTag: string;
  question: string;
  answer: string;
  inputKind?: "choice" | "text" | "image_upload";
};

export type AskReceiptStructuredContent = {
  schemaVersion: typeof ASK_RECEIPT_SCHEMA_VERSION;
  personaLabel: string | null;
  askProgress: { current: number; total: number } | null;
  entries: AskReceiptEntry[];
};

export function parseAskReceiptStructuredContent(
  value: unknown,
): AskReceiptStructuredContent | null {
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== ASK_RECEIPT_SCHEMA_VERSION) return null;
  if (!Array.isArray(obj.entries)) return null;
  const entries = obj.entries.filter(
    (e): e is AskReceiptEntry =>
      Boolean(e) &&
      typeof e === "object" &&
      typeof (e as AskReceiptEntry).question === "string" &&
      typeof (e as AskReceiptEntry).answer === "string",
  );
  return {
    schemaVersion: ASK_RECEIPT_SCHEMA_VERSION,
    personaLabel: typeof obj.personaLabel === "string" ? obj.personaLabel : null,
    askProgress:
      obj.askProgress &&
      typeof obj.askProgress === "object" &&
      typeof (obj.askProgress as { current?: unknown }).current === "number" &&
      typeof (obj.askProgress as { total?: unknown }).total === "number"
        ? {
            current: (obj.askProgress as { current: number }).current,
            total: (obj.askProgress as { total: number }).total,
          }
        : null,
    entries,
  };
}

export function AskReceiptCard({
  receipt,
  className,
  defaultOpen = true,
}: {
  receipt: AskReceiptStructuredContent;
  className?: string;
  defaultOpen?: boolean;
}) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(defaultOpen);
  const roundCount = receipt.entries.length;
  const progressLabel = roundCount > 0 ? `${roundCount}/${roundCount}` : null;

  return (
    <div
      className={cn(
        "w-full min-w-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-950/95 text-sm shadow-sm dark:bg-black/70",
        className,
      )}
      data-ask-receipt="1"
    >
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-zinc-400" aria-hidden />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-zinc-400" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-200">
          {progressLabel ? t("ask.progress", { progress: progressLabel }) : t("ask.done")}
        </span>
        {receipt.personaLabel ? (
          <span className="max-w-[50%] shrink-0 truncate text-[11px] text-zinc-500">
            {receipt.personaLabel}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="space-y-1.5 border-t border-white/5 px-3 py-2.5 text-[13px] leading-relaxed text-zinc-300">
          {receipt.entries.map((entry, i) => (
            <p key={`${entry.intentTag}-${i}`} className="min-w-0 whitespace-pre-wrap break-words">
              <span className="text-zinc-400">{entry.question}</span>
              <span className="text-zinc-500">：</span>
              <span className="text-zinc-200">{entry.answer}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
