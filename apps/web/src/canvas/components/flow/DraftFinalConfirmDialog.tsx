"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@canvas/components/ui/alert-dialog";
import { ToggleGroup, ToggleGroupItem } from "@canvas/components/ui/toggle-group";
import type { DraftFinalOutputFormat } from "@canvas/hooks/flow/node/useSeedanceDraftFinal";
import type { SeedanceDraftChannel } from "@canvas/lib/flow/seedanceDraft";

const OUTPUT_FORMATS: DraftFinalOutputFormat[] = ["mp4", "mov"];

type DraftFinalConfirmDialogProps = {
  channel: SeedanceDraftChannel;
  alreadyGenerated: boolean;
  submitting: boolean;
  defaultOutputFormat: DraftFinalOutputFormat;
  onCancel: () => void;
  onConfirm: (outputFormat: DraftFinalOutputFormat) => void;
};

/** 调用方在打开时挂载、关闭时卸载，输出格式每次打开都从默认值开始 */
export function DraftFinalConfirmDialog({
  channel,
  alreadyGenerated,
  submitting,
  defaultOutputFormat,
  onCancel,
  onConfirm,
}: DraftFinalConfirmDialogProps) {
  const t = useTranslations("flow");
  const [outputFormat, setOutputFormat] = useState<DraftFinalOutputFormat>(defaultOutputFormat);
  const channelLabel = t(`seedanceDraft.channel.${channel}`);

  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next && !submitting) onCancel();
      }}
    >
      <AlertDialogContent className="max-w-md gap-5 p-5 sm:rounded-xl">
        <AlertDialogHeader className="space-y-2 text-left">
          <AlertDialogTitle className="text-base font-semibold">
            {t("seedanceDraft.dialog.title", { channel: channelLabel })}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-foreground">
            {t("seedanceDraft.dialog.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">
            {t("seedanceDraft.dialog.outputFormat")}
          </span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={outputFormat}
            disabled={submitting}
            onValueChange={(value) => {
              if (value === "mp4" || value === "mov") setOutputFormat(value);
            }}
          >
            {OUTPUT_FORMATS.map((format) => (
              <ToggleGroupItem key={format} value={format} className="px-3 uppercase">
                {format}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div className="space-y-1 text-xs text-muted-foreground">
          <p>{t("seedanceDraft.dialog.detailNote")}</p>
          {alreadyGenerated ? (
            <p className="text-amber-600 dark:text-amber-400">
              {t("seedanceDraft.dialog.alreadyGenerated")}
            </p>
          ) : null}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel
            className="border-transparent bg-muted text-foreground shadow-none hover:bg-muted/80"
            disabled={submitting}
            onClick={onCancel}
          >
            {t("seedanceDraft.dialog.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={submitting}
            onClick={(event) => {
              event.preventDefault();
              if (submitting) return;
              onConfirm(outputFormat);
            }}
          >
            {submitting ? t("seedanceDraft.dialog.submitting") : t("seedanceDraft.dialog.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
