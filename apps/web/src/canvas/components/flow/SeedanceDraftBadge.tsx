"use client";

import { useTranslations } from "next-intl";
import {
  draftBadgeLabelKey,
  resolveDraftExpiry,
  type SeedanceDraftMedia,
} from "@canvas/lib/flow/seedanceDraft";
import { cn } from "@canvas/lib/utils";

/**
 * 视频结果上的样片 / 正片角标：左上角渠道与阶段，样片在底部显示有效期。
 * 右上角留给结果数量角标与「新建节点」按钮。
 */
export function SeedanceDraftBadge({
  meta,
  now,
  expiryPlacement = "bottom-right",
  onLocateSource,
}: {
  meta: SeedanceDraftMedia;
  now: number;
  expiryPlacement?: "bottom-right" | "bottom-left";
  /** 正片角标上的「由样片生成」，点击定位回样片节点 */
  onLocateSource?: () => void;
}) {
  const t = useTranslations("flow");
  const label = t(`seedanceDraft.badge.${draftBadgeLabelKey(meta)}`);
  const expiry = meta.stage === "draft" ? resolveDraftExpiry(meta.expiresAt, now) : null;

  return (
    <>
      <div className="pointer-events-none absolute top-2 right-24 left-2 z-30 flex flex-col items-start gap-1">
        <span
          className={cn(
            "max-w-full truncate rounded bg-background/80 px-2 py-1 text-xs font-medium",
            meta.stage === "final" && "text-primary",
          )}
        >
          {label}
        </span>
        {meta.stage === "final" && onLocateSource ? (
          <button
            type="button"
            className="nodrag nopan pointer-events-auto rounded bg-background/80 px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onLocateSource();
            }}
          >
            {t("seedanceDraft.fromDraft")}
          </button>
        ) : null}
      </div>
      {expiry ? (
        <span
          className={cn(
            "pointer-events-none absolute bottom-2 z-30 rounded bg-background/80 px-2 py-0.5 text-xs",
            expiryPlacement === "bottom-right" ? "right-2" : "left-2",
            expiry.state === "expired" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {expiry.state === "active"
            ? t("seedanceDraft.expiry.active", { days: expiry.daysLeft })
            : t(`seedanceDraft.expiry.${expiry.state}`)}
        </span>
      ) : null}
    </>
  );
}
