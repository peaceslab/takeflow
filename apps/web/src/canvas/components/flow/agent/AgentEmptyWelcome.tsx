"use client";

import { useTranslations } from "next-intl";
import { cn } from "@canvas/lib/utils";

/**
 * Empty Agent chat welcome — shown when a conversation has no messages yet.
 * The panel owns the background; this component only positions the brand copy.
 */
export function AgentEmptyWelcome({ className }: { className?: string }) {
  const t = useTranslations("flow.agentWelcome");
  return (
    <div
      className={cn(
        "flex min-h-[min(28rem,calc(100dvh-14rem))] w-full flex-col items-start justify-center px-[clamp(20px,8%,40px)] py-10",
        className,
      )}
    >
      <div className="w-full text-left">
        <span aria-label="TakeFlow" role="img" className="tf-mark size-8" />

        <div className="mt-2.5 space-y-0.5 text-white/85">
          <p className="text-xs font-normal leading-[1.35]">{t("hello")}</p>
          <p className="text-xs font-normal leading-[1.35]">{t("skills")}</p>
          <p className="text-xs font-normal leading-[1.35]">{t("start")}</p>
        </div>
      </div>
    </div>
  );
}
