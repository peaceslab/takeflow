"use client";

import { useTranslations } from "next-intl";

import { MessageSquare } from "lucide-react";
import { CrescentSpinner } from "@/components/crescent-spinner";
import { cn } from "@canvas/lib/utils";
import {
  type AgentWaitIndicatorKind,
  resolveAgentWaitIndicator,
} from "@canvas/lib/agent/wait-indicator";

export type { AgentWaitIndicatorKind };
export { resolveAgentWaitIndicator };

export function AgentWaitIndicator({
  kind,
  label,
  className,
}: {
  kind: AgentWaitIndicatorKind;
  /** Optional user-facing label override (never internal capability IDs). */
  label?: string | null;
  className?: string;
}) {
  const t = useTranslations("flow");
  if (!kind) return null;

  if (kind === "asking") {
    return (
      <div
        className={cn(
          "flex min-w-0 items-center gap-2 text-sm text-muted-foreground",
          className,
        )}
        role="status"
        aria-live="polite"
      >
        <MessageSquare className="size-4 shrink-0 opacity-80" aria-hidden />
        <span className="min-w-0 truncate">{label ?? t("wait.asking")}</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 text-sm text-muted-foreground",
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <CrescentSpinner size={16} className="shrink-0 text-zinc-200" />
      <span className="min-w-0 truncate">{label ?? t("wait.thinking")}</span>
    </div>
  );
}
