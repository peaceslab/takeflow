"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { GenerationHistoryBrowser } from "@canvas/components/history/GenerationHistoryBrowser";
import { SubjectLibrary } from "@canvas/components/subjects/SubjectLibrary";
import { cn } from "@canvas/lib/utils";

type AssetsTab = "history" | "subjects";

export function AssetsPage() {
  const t = useTranslations("flow.subjects");
  const [tab, setTab] = useState<AssetsTab>("history");

  return (
    <div className="tf-scroll flex h-full flex-1 flex-col overflow-y-auto">
      <div className="space-y-5 px-6 py-6">
        <div>
          <h1 className="text-xl font-medium text-zinc-100">{t("pageTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("pageHint")}</p>
        </div>
        <div className="inline-flex rounded-full bg-white/10 p-1" role="tablist" aria-label="资产分类">
          {(
            [
              ["history", t("tabHistory")],
              ["subjects", t("tabSubjects")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={cn(
                "h-8 min-w-[72px] rounded-full px-4 text-[13px]",
                tab === value ? "bg-white text-zinc-950" : "text-zinc-300 hover:text-zinc-100",
              )}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "history" ? (
          <GenerationHistoryBrowser variant="page" embedded />
        ) : (
          <SubjectLibrary />
        )}
      </div>
    </div>
  );
}
