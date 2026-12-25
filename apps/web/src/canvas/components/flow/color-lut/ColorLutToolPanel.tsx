"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";
import { useStore } from "@xyflow/react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@canvas/components/ui/button";
import { Card } from "@canvas/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@canvas/components/ui/tabs";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import type {
  ColorLutPanelTab,
  ColorLutTool,
} from "@canvas/hooks/flow/node/useColorLutTools";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import { cn } from "@canvas/lib/utils";
import { ColorGradeAdjustmentSliders } from "./ColorGradeAdjustmentSliders";
import { ColorGradeAdvancedDialog } from "./ColorGradeAdvancedDialog";
import { ColorLutCompareButton } from "./ColorLutCompareButton";
import { ColorLutDialog } from "./ColorLutDialog";
import { ColorLutIntensity, ColorLutPresetPicker } from "./ColorLutPresetPicker";
import { ColorLutSplitStage } from "./ColorLutSplitStage";
import { ColorLutViewMode } from "./ColorLutViewMode";

const tabTriggerClass =
  "h-auto rounded-none bg-transparent px-0 py-0 text-xs text-[#6b6d74] shadow-none hover:text-[#b5b7bd] data-[state=active]:bg-transparent data-[state=active]:text-white data-[state=active]:shadow-none";

export function ColorLutToolPanel({
  tool,
  videoRef,
}: {
  tool: ColorLutTool;
  videoRef?: RefObject<HTMLVideoElement | null>;
}) {
  const t = useTranslations("flow");
  const locale = useLocale();
  const followStyle = useCanvasNodeFollowStyle("top");
  const zoom = useStore((state) => state.transform[2] || 1);
  const { canCompare, isSubmitting, setComparing } = tool;
  const [resetSpin, setResetSpin] = useState(false);
  const [splitAspect, setSplitAspect] = useState(16 / 9);
  const reportSplitAspect = useCallback((next: number) => {
    setSplitAspect((current) => (Math.abs(current - next) < 0.01 ? current : next));
  }, []);
  const externalSplit = tool.compareMode === "split" && !tool.isAdvancedOpen;
  // 并排层用 scale(1/zoom) 保持屏幕尺寸，视觉高度是布局高度除以缩放。
  // 面板若仍按布局高度下移，放大画布时就会和并排拉开距离。
  const safeZoom = zoom > 0 ? zoom : 1;
  const panelOffset = externalSplit
    ? `calc(${belowNodeAnchorMargin("0.75rem")} + (((600px - 8px) / 2) / ${splitAspect} + 0.75rem) / ${safeZoom})`
    : belowNodeAnchorMargin("1rem");

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      );
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== " " || event.repeat || isTypingTarget(event.target)) return;
      if (!canCompare || isSubmitting) return;
      event.preventDefault();
      setComparing(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== " ") return;
      setComparing(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      setComparing(false);
    };
  }, [canCompare, isSubmitting, setComparing]);

  return (
    <>
      {externalSplit && (
        <ColorLutSplitStage
          tool={tool}
          videoRef={videoRef}
          imageUrl={tool.kind === "image" ? tool.previewSource?.url : undefined}
          onAspectRatio={reportSplitAspect}
          className="nodrag nopan nowheel pointer-events-auto absolute left-1/2 top-full w-[600px]"
          style={{
            zIndex: 1200,
            marginTop: belowNodeAnchorMargin("0.75rem"),
            ...followStyle,
          }}
        />
      )}
      <Card
        aria-label={t("colorLut.label")}
        className="nodrag nopan nowheel nokey prevent-zoom pointer-events-auto absolute left-1/2 top-full flex w-[600px] flex-col gap-0 rounded-2xl border-0 bg-[#151517] px-[18px] pb-3.5 pt-4 text-[#ececee] shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_24px_48px_-16px_rgba(0,0,0,0.7)]"
        style={{
          zIndex: 1200,
          marginTop: panelOffset,
          ...followStyle,
        }}
      >
        <Tabs
          value={tool.activeTab}
          onValueChange={(value) => tool.setActiveTab(value as ColorLutPanelTab)}
          className="flex flex-col gap-0"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-[18px]">
              <h4 className="border-r border-[#2a2a2e] pr-4 text-[13px] font-semibold text-white">
                {t("colorLut.label")}
              </h4>
              <TabsList className="h-auto gap-[18px] bg-transparent p-0 text-[#6b6d74]">
                <TabsTrigger value="presets" className={tabTriggerClass}>
                  {t("colorLut.tabs.presets")}
                </TabsTrigger>
                <TabsTrigger value="custom" className={cn(tabTriggerClass, "gap-1.5")}>
                  {t("colorLut.tabs.custom")}
                  {tool.hasAdjustments && (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-[#3cc6ec]" />
                  )}
                </TabsTrigger>
              </TabsList>
            </div>
            <div className="flex items-center gap-4">
              {tool.activeTab === "presets" && (
                <button
                  type="button"
                  className="flex items-center gap-0.5 text-xs text-[#8a8c93] transition-colors hover:text-white disabled:opacity-40"
                  onClick={tool.openDialog}
                  disabled={tool.presets.length === 0}
                >
                  {t("colorLut.more")}
                  <ChevronRight className="size-3" />
                </button>
              )}
              <button
                type="button"
                className="flex text-[#6b6d74] transition-colors hover:text-white disabled:opacity-40"
                onClick={tool.close}
                disabled={tool.isSubmitting}
                aria-label={t("colorLut.cancel")}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          </div>

          <TabsContent value="presets" className="mt-4">
            <ColorLutPresetPicker
              tool={tool}
              videoRef={videoRef}
              imageUrl={tool.kind === "image" ? tool.previewSource?.url : undefined}
              liveThumbs={!tool.isAdvancedOpen && !tool.isDialogOpen}
            />
          </TabsContent>

          <TabsContent value="custom" className="mt-4 flex flex-col gap-2">
            <ColorGradeAdjustmentSliders
              adjustments={tool.adjustments}
              disabled={tool.isSubmitting}
              onChange={tool.setAdjustment}
              onReset={tool.resetAdjustment}
              onResetAll={tool.resetAdjustments}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 justify-between border-[#2e2e33] bg-transparent text-xs text-[#d6d7db] hover:bg-[#1f1f22] hover:text-white"
              disabled={tool.isSubmitting}
              onClick={() => tool.openAdvanced(videoRef?.current?.currentTime ?? 0)}
            >
              <span className="flex items-center gap-1.5">
                {t("colorLut.advancedEntry")}
                {tool.hasAdvancedChanges && (
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-[#3cc6ec]" />
                )}
              </span>
              <ChevronRight className="size-3.5" />
            </Button>
          </TabsContent>
        </Tabs>

        <ColorLutIntensity tool={tool} />

        <div className="-mx-[18px] mb-3 mt-4 h-px bg-[#222226]" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="flex size-8 items-center justify-center rounded-lg text-[#8a8c93] transition-colors hover:bg-[#1f1f22] hover:text-white disabled:opacity-40"
              aria-label={t("colorLut.resetLook")}
              title={t("colorLut.resetLook")}
              disabled={tool.isSubmitting}
              onClick={() => {
                tool.resetLook();
                setResetSpin(true);
                window.setTimeout(() => setResetSpin(false), 350);
                toast(t("colorLut.resetDone"));
              }}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={cn("transition-transform duration-300", resetSpin && "-rotate-90")}
              >
                <path d="M3 12a9 9 0 1 0 3-6.7" />
                <path d="M3 4v5h5" />
              </svg>
            </button>
            <ColorLutCompareButton tool={tool} />
          </div>
          <div className="flex items-center gap-2">
            <ColorLutViewMode tool={tool} />
            <button
              type="button"
              className="ml-1.5 flex h-8 items-center rounded-lg bg-[#3cc6ec] px-[22px] text-xs font-semibold text-[#04212b] transition hover:brightness-110 hover:shadow-[0_6px_18px_-6px_rgba(60,198,236,0.6)] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              disabled={!tool.canApply}
              onClick={() => void tool.submit()}
            >
              {tool.isSubmitting ? (
                <>
                  <Loader2 className="mr-1 size-3.5 animate-spin" />
                  {t("colorLut.applying")}
                </>
              ) : (
                t("colorLut.apply")
              )}
            </button>
          </div>
        </div>
      </Card>

      <ColorLutDialog
        open={tool.isDialogOpen && !tool.isAdvancedOpen}
        presets={tool.presets}
        categories={tool.categories}
        locale={locale}
        selectedPresetId={tool.selectedPresetId}
        kind={tool.kind}
        imageUrl={tool.kind === "image" ? tool.previewSource?.url : undefined}
        videoRef={videoRef}
        onOpenChange={(next) => (next ? tool.openDialog() : tool.closeDialog())}
        onConfirm={tool.confirmDialog}
      />
      <ColorGradeAdvancedDialog tool={tool} />
    </>
  );
}
