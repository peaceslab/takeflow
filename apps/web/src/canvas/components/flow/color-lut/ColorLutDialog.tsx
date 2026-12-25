"use client";

import { useMemo, useState, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Input } from "@canvas/components/ui/input";
import type { ColorLutCategoryOption, ColorLutPreset } from "@canvas/lib/api/colorLuts";
import {
  filterColorLutPresets,
  resolveColorLutCategoryName,
  resolveColorLutName,
  type ColorLutMediaKind,
} from "@canvas/lib/flow/colorLut";
import { cn } from "@canvas/lib/utils";
import { useColorLutLiveThumbs } from "./ColorLutLiveThumbs";

type ColorLutDialogProps = {
  open: boolean;
  presets: ColorLutPreset[];
  categories: ColorLutCategoryOption[];
  locale: string;
  selectedPresetId: string | null;
  kind: ColorLutMediaKind;
  imageUrl?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  onOpenChange: (open: boolean) => void;
  onConfirm: (presetId: string) => void;
};

export function ColorLutDialog({
  open,
  presets,
  categories,
  locale,
  selectedPresetId,
  kind,
  imageUrl,
  videoRef,
  onOpenChange,
  onConfirm,
}: ColorLutDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        {/* DialogContent 关闭即卸载，筛选与待选状态随每次打开重置 */}
        <ColorLutDialogBody
          presets={presets}
          categories={categories}
          locale={locale}
          selectedPresetId={selectedPresetId}
          kind={kind}
          imageUrl={imageUrl}
          videoRef={videoRef}
          onCancel={() => onOpenChange(false)}
          onConfirm={onConfirm}
        />
      </DialogContent>
    </Dialog>
  );
}

function ColorLutDialogBody({
  presets,
  categories,
  locale,
  selectedPresetId,
  kind,
  imageUrl,
  videoRef,
  onCancel,
  onConfirm,
}: {
  presets: ColorLutPreset[];
  categories: ColorLutCategoryOption[];
  locale: string;
  selectedPresetId: string | null;
  kind: ColorLutMediaKind;
  imageUrl?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  onCancel: () => void;
  onConfirm: (presetId: string) => void;
}) {
  const t = useTranslations("flow");
  const [categoryId, setCategoryId] = useState<string | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(selectedPresetId);

  const visible = useMemo(
    () => filterColorLutPresets(presets, { categoryId, keyword }),
    [categoryId, keyword, presets],
  );
  const registerThumb = useColorLutLiveThumbs({
    enabled: visible.length > 0 && (kind === "image" ? Boolean(imageUrl) : Boolean(videoRef)),
    presets: visible,
    kind,
    imageUrl,
    videoRef,
    selectedPresetId,
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("colorLut.dialogTitle")}</DialogTitle>
        <DialogDescription className="sr-only">{t("colorLut.dialogDescription")}</DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={categoryId === "all" ? "secondary" : "ghost"}
          onClick={() => setCategoryId("all")}
        >
          {t("colorLut.all")}
        </Button>
        {categories.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={categoryId === item.id ? "secondary" : "ghost"}
            onClick={() => setCategoryId(item.id)}
          >
            {resolveColorLutCategoryName(item, locale)}
          </Button>
        ))}
        <div className="relative ml-auto w-60">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={t("colorLut.search")}
            className="pl-8"
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{t("colorLut.noMatch")}</p>
      ) : (
        <div className="grid max-h-128 grid-cols-4 gap-3 overflow-y-auto pb-1 pl-0.5 pr-1 pt-1">
          {visible.map((preset) => {
            const selected = pendingId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setPendingId(preset.id)}
                onDoubleClick={() => onConfirm(preset.id)}
                className="group flex flex-col items-center gap-2 text-center outline-none"
              >
                <span
                  className={cn(
                    "block w-full rounded-[11px] p-0.5 transition duration-200",
                    selected
                      ? "bg-white shadow-[0_6px_18px_-6px_rgba(255,255,255,0.35)]"
                      : "bg-transparent group-hover:-translate-y-0.5 group-hover:bg-[#3a3a40] group-focus-visible:-translate-y-0.5 group-focus-visible:bg-[#3a3a40] group-active:scale-[0.96]",
                  )}
                >
                  <span
                    className={cn(
                      "relative block aspect-video w-full overflow-hidden rounded-[9px] border-2 border-transparent bg-[#0d0d0f]",
                      selected && "border-[#151517]",
                    )}
                  >
                    <canvas
                      ref={(node) => registerThumb(preset.id, node)}
                      aria-hidden="true"
                      className="absolute inset-0 size-full object-cover"
                    />
                  </span>
                </span>
                <span
                  className={cn(
                    "w-full truncate text-xs tracking-wide transition-colors",
                    selected
                      ? "font-medium text-white"
                      : "text-[#77797f] group-hover:text-[#c3c5ca] group-focus-visible:text-[#c3c5ca]",
                  )}
                >
                  {resolveColorLutName(preset, locale)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("colorLut.cancel")}
        </Button>
        <Button
          type="button"
          disabled={!pendingId}
          onClick={() => pendingId && onConfirm(pendingId)}
        >
          {t("colorLut.confirm")}
        </Button>
      </DialogFooter>
    </>
  );
}
