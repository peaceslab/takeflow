"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { IconCopy, IconDownload, IconTrash } from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@canvas/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@canvas/components/ui/dialog";
import { useFlowProjects } from "@canvas/hooks/api/useFlow";
import { useDeleteGenerationHistoryItem } from "@canvas/hooks/api/useGenerationHistory";
import type { Asset } from "@canvas/types/asset";

const MODE_KEYS = new Set([
  "text-to-image",
  "image-to-image",
  "text-to-video",
  "image-to-video",
  "multi-image-reference",
]);

export function GenerationHistoryDetailDialog({
  asset,
  onOpenChange,
  onDragStart,
}: {
  asset: Asset | null;
  onOpenChange: (open: boolean) => void;
  /** 画布侧栏里预览图也能直接拖到画布 */
  onDragStart?: (event: React.DragEvent<HTMLElement>, asset: Asset) => void;
}) {
  return (
    <Dialog open={Boolean(asset)} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        {asset ? (
          <DetailBody
            key={asset.id}
            asset={asset}
            onDone={() => onOpenChange(false)}
            onDragStart={onDragStart}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DetailBody({
  asset,
  onDone,
  onDragStart,
}: {
  asset: Asset;
  onDone: () => void;
  onDragStart?: (event: React.DragEvent<HTMLElement>, asset: Asset) => void;
}) {
  const t = useTranslations("flow.history");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleteItem = useDeleteGenerationHistoryItem();
  const { data: projectData } = useFlowProjects({ page: 1, limit: 100 }, { enabled: Boolean(asset.project_id) });
  const params = asset.generation_params ?? {};

  const canvasName =
    asset.project_id && projectData
      ? (projectData.data.find((project) => project.id === asset.project_id)?.name ?? t("unknownCanvas"))
      : null;
  const source =
    params.source === "create" ? t("sourceCreate") : canvasName ? `${t("sourceCanvas")} · ${canvasName}` : null;
  const mode = asset.generation_mode && MODE_KEYS.has(asset.generation_mode) ? t(`mode.${asset.generation_mode}`) : null;

  const rows: Array<[string, string | null | undefined]> = [
    [t("param.model"), asset.model_name || asset.provider],
    [t("param.mode"), mode],
    [t("param.ratio"), asset.aspect_ratio],
    [t("param.resolution"), asset.resolution],
    [t("param.size"), asset.width && asset.height ? `${asset.width} × ${asset.height}` : null],
    [t("param.count"), params.count ? t("countValue", { count: params.count }) : null],
    [t("param.quality"), params.quality],
    [t("param.duration"), params.duration ? t("durationValue", { seconds: params.duration }) : null],
    [t("param.sound"), typeof params.hasSound === "boolean" ? (params.hasSound ? t("soundOn") : t("soundOff")) : null],
    [t("param.references"), params.referenceCount ? t("countValue", { count: params.referenceCount }) : null],
    [t("param.source"), source],
    [t("param.createdAt"), new Date(asset.created_at).toLocaleString("zh-CN", { hour12: false })],
  ];

  const copyPrompt = async () => {
    if (!asset.prompt) return;
    try {
      await navigator.clipboard.writeText(asset.prompt);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const remove = () => {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    deleteItem.mutate(asset.id, {
      onSuccess: () => {
        toast.success(t("deleted"));
        onDone();
      },
      onError: (error) => toast.error(error instanceof Error ? error.message : t("deleteFailed")),
    });
  };

  const draggableProps = onDragStart
    ? { draggable: true, onDragStart: (event: React.DragEvent<HTMLElement>) => onDragStart(event, asset) }
    : {};

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="flex min-h-64 flex-1 items-center justify-center bg-black/60 p-4">
        {asset.file_type === "video" ? (
          <video src={asset.oss_url} controls className="max-h-[70vh] max-w-full rounded-md" {...draggableProps} />
        ) : asset.file_type === "audio" ? (
          <audio src={asset.oss_url} controls className="w-full max-w-md" />
        ) : (
          <img
            src={asset.oss_url}
            alt={asset.prompt || asset.file_name}
            className="max-h-[70vh] max-w-full rounded-md object-contain"
            {...draggableProps}
          />
        )}
      </div>
      <div className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-border/60 p-5 md:w-80 md:border-l md:border-t-0">
        <div>
          <DialogTitle className="text-base">{t("detailTitle")}</DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            {onDragStart ? t("detailDragHint") : t("detailHint")}
          </DialogDescription>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>{t("param.prompt")}</span>
            {asset.prompt ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => void copyPrompt()}
              >
                <IconCopy className="size-3" />
                {t("copyPrompt")}
              </button>
            ) : null}
          </div>
          <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm leading-relaxed">
            {asset.prompt || t("noPrompt")}
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
          {rows
            .filter((row): row is [string, string] => Boolean(row[1]))
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="truncate text-foreground" title={value}>
                  {value}
                </dd>
              </div>
            ))}
        </dl>
        <div className="mt-auto flex gap-2 pt-2">
          <Button asChild variant="secondary" size="sm" className="flex-1">
            <a href={asset.oss_url} download={asset.file_name}>
              <IconDownload className="size-4" />
              {t("download")}
            </a>
          </Button>
          <Button
            type="button"
            variant={confirmingDelete ? "destructive" : "ghost"}
            size="sm"
            className="flex-1"
            disabled={deleteItem.isPending}
            onClick={remove}
          >
            <IconTrash className="size-4" />
            {confirmingDelete ? t("deleteConfirm") : t("delete")}
          </Button>
        </div>
      </div>
    </div>
  );
}
