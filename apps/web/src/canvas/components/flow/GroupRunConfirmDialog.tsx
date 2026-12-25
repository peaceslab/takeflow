"use client";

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

type GroupRunConfirmDialogProps = {
  open: boolean;
  countLine: string;
  onCancel: () => void;
  onStart: () => void;
};

export function GroupRunConfirmDialog({
  open,
  countLine,
  onCancel,
  onStart,
}: GroupRunConfirmDialogProps) {
  const t = useTranslations("groupRun");
  const count = /\d+/.exec(countLine)?.[0] ?? "0";

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <AlertDialogContent className="w-max max-w-[calc(100vw-2rem)] gap-5 p-5 sm:rounded-xl">
        <AlertDialogHeader className="space-y-2 text-left">
          <AlertDialogTitle className="text-base font-semibold">{t("title")}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-nowrap text-sm text-foreground">
            {t("confirm", { count })}
          </AlertDialogDescription>
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {t("note")}
          </p>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="border-transparent bg-muted text-foreground shadow-none hover:bg-muted/80"
            onClick={onCancel}
          >
            {t("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              onStart();
            }}
          >
            {t("start")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
