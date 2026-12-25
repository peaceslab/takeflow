"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, ChevronRight, Loader2, Pause, Play, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@canvas/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Slider } from "@canvas/components/ui/slider";
import type { ColorLutTool } from "@canvas/hooks/flow/node/useColorLutTools";
import { getImageProxyUrl, getOssAccessibleUrl, getOssImageResizeUrl } from "@canvas/lib/api/oss";
import { applyColorGradeBeforeHsl, buildCurveInputHistogram } from "@canvas/lib/flow/colorGrade";
import { pickHslBand, type HslBand } from "@canvas/lib/flow/colorHsl";
import { COLOR_LUT_PREVIEW_MAX_LONG_EDGE } from "@canvas/lib/flow/colorLut";
import { IDENTITY_LUT } from "@canvas/lib/lut/identityLut";
import type { Rgb } from "@canvas/lib/lut/sampleLut";
import { cn } from "@canvas/lib/utils";
import { ColorCurvesEditor } from "./ColorCurvesEditor";
import { ColorGradeAdjustmentSliders } from "./ColorGradeAdjustmentSliders";
import { ColorHslEditor } from "./ColorHslEditor";
import { ColorWheelEditor } from "./ColorWheelEditor";
import { ColorLutCompareButton } from "./ColorLutCompareButton";
import { ColorLutDialog } from "./ColorLutDialog";
import { ColorLutPresetPicker } from "./ColorLutPresetPicker";
import { ColorLutPreviewOverlay } from "./ColorLutPreviewOverlay";
import { ColorLutViewMode } from "./ColorLutViewMode";

const THUMBNAIL_MAX_WIDTH = 256;
const HISTOGRAM_DEBOUNCE_MS = 150;

type GroupId = "presets" | "basic" | "wheels" | "curves" | "hsl";
type Thumbnail = { data: Uint8ClampedArray; width: number; height: number };

function captureThumbnail(source: HTMLImageElement | HTMLVideoElement): Thumbnail | null {
  const isVideo = source instanceof HTMLVideoElement;
  const naturalWidth = isVideo ? source.videoWidth : source.naturalWidth;
  const naturalHeight = isVideo ? source.videoHeight : source.naturalHeight;
  if (!naturalWidth || !naturalHeight) return null;
  const scale = Math.min(1, THUMBNAIL_MAX_WIDTH / naturalWidth);
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  try {
    context.drawImage(source, 0, 0, width, height);
    return { data: context.getImageData(0, 0, width, height).data, width, height };
  } catch {
    // 素材不允许跨域读像素时没有分布图，吸管也不可用，预览本身不受影响。
    return null;
  }
}

function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function AdvancedGroup({
  title,
  open,
  changed,
  onToggle,
  action,
  children,
}: {
  title: string;
  open: boolean;
  changed: boolean;
  onToggle: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-border px-4 py-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex flex-1 items-center gap-1.5 text-left text-sm font-semibold outline-none focus-visible:underline"
        >
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          {title}
          {changed && <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />}
        </button>
        {action}
      </div>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}

export function ColorGradeAdvancedDialog({ tool }: { tool: ColorLutTool }) {
  const locale = useLocale();
  const [picking, setPicking] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  return (
    <>
      <Dialog
        open={tool.isAdvancedOpen}
        onOpenChange={(next) => {
          if (next) return;
          setPicking(false);
          tool.closeAdvanced();
        }}
      >
        <DialogContent
          hideCloseButton
          className="nokey flex h-[85vh] w-[90vw] max-w-7xl flex-col gap-0 overflow-hidden p-0"
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            if (picking) {
              event.preventDefault();
              setPicking(false);
              return;
            }
            if (tool.isSubmitting) event.preventDefault();
          }}
        >
          {tool.isAdvancedOpen && (
            <AdvancedBody
              tool={tool}
              picking={picking}
              setPicking={setPicking}
              videoRef={videoRef}
            />
          )}
        </DialogContent>
      </Dialog>
      <ColorLutDialog
        open={tool.isDialogOpen && tool.isAdvancedOpen}
        presets={tool.presets}
        categories={tool.categories}
        locale={locale}
        selectedPresetId={tool.selectedPresetId}
        kind={tool.kind}
        imageUrl={tool.kind === "image" ? tool.previewSource?.url : undefined}
        videoRef={tool.kind === "video" ? videoRef : undefined}
        onOpenChange={(next) => (next ? tool.openDialog() : tool.closeDialog())}
        onConfirm={tool.confirmDialog}
      />
    </>
  );
}

function AdvancedBody({
  tool,
  picking,
  setPicking,
  videoRef,
}: {
  tool: ColorLutTool;
  picking: boolean;
  setPicking: (next: boolean | ((prev: boolean) => boolean)) => void;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const t = useTranslations("flow");
  const { kind, intensity, adjustments, wheels, handleAdvancedSourceError, advancedStartTime } = tool;
  const sourceUrl = tool.previewSource?.url;
  const [openGroups, setOpenGroups] = useState<Record<GroupId, boolean>>(() => ({
    presets: true,
    basic: true,
    wheels: tool.hasWheels,
    curves: tool.hasCurves,
    hsl: tool.hasHsl,
  }));
  const [selectedBand, setSelectedBand] = useState<HslBand>("red");
  const [thumbnail, setThumbnail] = useState<Thumbnail | null>(null);
  const [histogram, setHistogram] = useState<Float32Array | null>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const [box, setBox] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(tool.previewSource?.duration ?? 0);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const histogramLut = tool.previewLut ?? IDENTITY_LUT;

  const toggleGroup = (id: GroupId) => setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  useEffect(() => {
    if (kind !== "video" || !sourceUrl) return;
    let cancelled = false;
    getOssAccessibleUrl(sourceUrl)
      .then((url) => {
        if (!cancelled) setVideoUrl(url || sourceUrl);
      })
      .catch(() => {
        if (!cancelled) setVideoUrl(sourceUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, sourceUrl]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !aspect) return;
    const update = () => {
      // 左右各留 16px 黑边，画面不再贴着预览区边缘。
      const sideGutter = 32;
      const availableWidth = Math.max(0, stage.clientWidth - sideGutter);
      const availableHeight = stage.clientHeight;
      if (availableWidth <= 0 || availableHeight <= 0) return;
      const width = Math.min(availableWidth, availableHeight * aspect);
      setBox({
        width: Math.floor(width),
        height: Math.floor(width / aspect),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [aspect]);

  const captureCurrent = useCallback(() => {
    const element = kind === "image" ? imageRef.current : videoRef.current;
    return element ? captureThumbnail(element) : null;
  }, [kind, videoRef]);

  const refreshThumbnail = useCallback(() => {
    // 只在加载、暂停和拖动进度后取帧。播放中的 timeupdate 不调用这里。
    setThumbnail(captureCurrent());
  }, [captureCurrent]);

  useEffect(() => {
    if (!thumbnail) return;
    const timer = window.setTimeout(() => {
      setHistogram(
        buildCurveInputHistogram(thumbnail.data, histogramLut, { intensity, adjustments, wheels }),
      );
    }, HISTOGRAM_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [adjustments, histogramLut, intensity, thumbnail, wheels]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    if (video.ended) video.currentTime = 0;
    void video.play().catch(() => setIsPlaying(false));
  };

  const handlePick = (event: MouseEvent<HTMLDivElement>) => {
    if (!picking) return;
    if ((event.target as HTMLElement).closest('[role="separator"]')) return;
    if (tool.isSubmitting) return;
    const snapshot = captureCurrent();
    if (!snapshot) {
      toast.info(t("colorLut.advanced.hsl.sampleFailed"));
      return;
    }
    setPicking(false);
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(
      snapshot.width - 1,
      Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * snapshot.width)),
    );
    const y = Math.min(
      snapshot.height - 1,
      Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * snapshot.height)),
    );
    const offset = (y * snapshot.width + x) * 4;
    const rgb: Rgb = [
      snapshot.data[offset] / 255,
      snapshot.data[offset + 1] / 255,
      snapshot.data[offset + 2] / 255,
    ];
    const band = pickHslBand(applyColorGradeBeforeHsl(histogramLut, rgb, tool.previewGrade));
    if (!band) {
      toast.info(t("colorLut.advanced.hsl.nearGray"));
      return;
    }
    setSelectedBand(band);
    setOpenGroups((prev) => ({ ...prev, hsl: true }));
  };

  const dismissLabel = tool.isReEdit ? t("colorLut.cancel") : t("colorLut.advanced.back");

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b border-border px-4 py-3">
        <DialogTitle className="text-base">{t("colorLut.advanced.title")}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("colorLut.advanced.description")}
        </DialogDescription>
        {tool.reEditPresetRemoved && (
          <p className="text-xs text-amber-500">{t("colorLut.advanced.presetRemoved")}</p>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto size-7"
          onClick={tool.closeAdvanced}
          disabled={tool.isSubmitting}
          aria-label={dismissLabel}
        >
          <X className="size-4" />
        </Button>
      </DialogHeader>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-64 min-w-0 flex-1 flex-col gap-3 p-4">
          <div
            ref={stageRef}
            className="relative flex min-h-0 w-full min-w-0 flex-1 items-center justify-center overflow-hidden bg-black"
          >
            <div
              className={cn(
                "relative max-h-full max-w-full overflow-hidden rounded-md bg-black",
                picking && "cursor-crosshair",
              )}
              style={box}
              onClick={handlePick}
            >
              {kind === "image" && sourceUrl && (
                <>
                  <img
                    ref={imageRef}
                    src={getImageProxyUrl(getOssImageResizeUrl(sourceUrl, COLOR_LUT_PREVIEW_MAX_LONG_EDGE))}
                    crossOrigin="anonymous"
                    alt=""
                    draggable={false}
                    className={cn(
                      "absolute inset-0 size-full object-cover",
                      tool.compareMode === "split" && !tool.isComparing && "invisible",
                    )}
                    onLoad={(event) => {
                      const image = event.currentTarget;
                      setAspect(image.naturalWidth / image.naturalHeight);
                      refreshThumbnail();
                    }}
                    onError={handleAdvancedSourceError}
                  />
                  <ColorLutPreviewOverlay
                    kind="image"
                    imageUrl={sourceUrl}
                    lut={tool.previewLut}
                    grade={tool.previewGrade}
                    hidden={tool.isComparing}
                    compareMode={tool.compareMode}
                    afterLabel={tool.previewPresetName}
                    hovering={tool.isHoverPreview}
                    resetEpoch={tool.previewResetEpoch}
                    showTransport={false}
                    embedSplit
                    mediaAspect={aspect ?? undefined}
                  />
                </>
              )}
              {kind === "video" && videoUrl && (
                <>
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    crossOrigin="anonymous"
                    preload="auto"
                    playsInline
                    className={cn(
                      "absolute inset-0 size-full object-cover",
                      tool.compareMode === "split" && !tool.isComparing && "invisible",
                    )}
                    onLoadedMetadata={(event) => {
                      const video = event.currentTarget;
                      setAspect(video.videoWidth / video.videoHeight);
                      if (Number.isFinite(video.duration)) setDuration(video.duration);
                      if (advancedStartTime > 0 && advancedStartTime < video.duration) {
                        video.currentTime = advancedStartTime;
                      }
                    }}
                    onLoadedData={refreshThumbnail}
                    onSeeked={refreshThumbnail}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => {
                      setIsPlaying(false);
                      refreshThumbnail();
                    }}
                    onEnded={() => setIsPlaying(false)}
                    onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                    onError={handleAdvancedSourceError}
                  />
                  <ColorLutPreviewOverlay
                    kind="video"
                    videoRef={videoRef}
                    lut={tool.previewLut}
                    grade={tool.previewGrade}
                    hidden={tool.isComparing}
                    compareMode={tool.compareMode}
                    afterLabel={tool.previewPresetName}
                    hovering={tool.isHoverPreview}
                    resetEpoch={tool.previewResetEpoch}
                    showTransport={false}
                    embedSplit
                    mediaAspect={aspect ?? undefined}
                  />
                </>
              )}
            </div>
          </div>
          {kind === "video" && (
            <div className="flex items-center gap-3">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                onClick={togglePlay}
                aria-label={isPlaying ? t("colorLut.pause") : t("colorLut.play")}
                title={isPlaying ? t("colorLut.pause") : t("colorLut.play")}
                disabled={tool.isSubmitting}
              >
                {isPlaying ? <Pause className="size-4" /> : <Play className="size-4" />}
              </Button>
              <Slider
                className="flex-1"
                min={0}
                max={Math.max(duration, 0.01)}
                step={0.01}
                value={[Math.min(currentTime, duration)]}
                aria-label={t("colorLut.advanced.seek")}
                disabled={tool.isSubmitting}
                onValueChange={(value) => {
                  const video = videoRef.current;
                  const next = value[0] ?? 0;
                  if (video) video.currentTime = next;
                  setCurrentTime(next);
                }}
              />
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {t("colorLut.advanced.time", {
                  current: formatTime(currentTime),
                  total: formatTime(duration),
                })}
              </span>
            </div>
          )}
        </div>

        <div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto border-t border-border lg:w-96 lg:flex-none lg:border-l lg:border-t-0">
          <AdvancedGroup
            title={t("colorLut.advanced.groups.presets")}
            open={openGroups.presets}
            changed={tool.selectedPresetId !== null}
            onToggle={() => toggleGroup("presets")}
            action={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-0.5 px-1.5 text-xs text-muted-foreground"
                onClick={tool.openDialog}
                disabled={tool.presets.length === 0 || tool.isSubmitting}
              >
                {t("colorLut.more")}
                <ChevronRight className="size-3.5" />
              </Button>
            }
          >
            <ColorLutPresetPicker
              tool={tool}
              videoRef={kind === "video" ? videoRef : undefined}
              imageUrl={kind === "image" ? sourceUrl : undefined}
              liveThumbs={!tool.isDialogOpen}
            />
          </AdvancedGroup>
          <AdvancedGroup
            title={t("colorLut.advanced.groups.basic")}
            open={openGroups.basic}
            changed={tool.hasAdjustments}
            onToggle={() => toggleGroup("basic")}
          >
            <ColorGradeAdjustmentSliders
              adjustments={tool.adjustments}
              disabled={tool.isSubmitting}
              onChange={tool.setAdjustment}
              onReset={tool.resetAdjustment}
              onResetAll={tool.resetAdjustments}
              resetAllLabel={t("colorLut.advanced.resetBasic")}
            />
          </AdvancedGroup>
          <AdvancedGroup
            title={t("colorLut.advanced.groups.wheels")}
            open={openGroups.wheels}
            changed={tool.hasWheels}
            onToggle={() => toggleGroup("wheels")}
          >
            <ColorWheelEditor
              wheels={tool.wheels}
              disabled={tool.isSubmitting}
              onPointChange={tool.setWheelPoint}
              onLumaChange={tool.setWheelLuma}
              onReset={tool.resetWheel}
            />
          </AdvancedGroup>
          <AdvancedGroup
            title={t("colorLut.advanced.groups.curves")}
            open={openGroups.curves}
            changed={tool.hasCurves}
            onToggle={() => toggleGroup("curves")}
          >
            <ColorCurvesEditor
              curves={tool.curves}
              histogram={histogram}
              disabled={tool.isSubmitting}
              onChange={tool.setCurve}
              onReset={tool.resetCurve}
              onPreset={tool.applyCurvePreset}
            />
          </AdvancedGroup>
          <AdvancedGroup
            title={t("colorLut.advanced.groups.hsl")}
            open={openGroups.hsl}
            changed={tool.hasHsl}
            onToggle={() => toggleGroup("hsl")}
          >
            <ColorHslEditor
              hsl={tool.hsl}
              selectedBand={selectedBand}
              picking={picking}
              disabled={tool.isSubmitting}
              onSelectBand={setSelectedBand}
              onTogglePicking={() => setPicking((prev) => !prev)}
              onChange={tool.setHslValue}
              onReset={tool.resetHsl}
            />
          </AdvancedGroup>
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-border px-4 py-3">
        <ColorLutCompareButton tool={tool} />
        <ColorLutViewMode tool={tool} />
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={tool.isSubmitting || !tool.hasChanges}
            onClick={tool.resetAllGrade}
          >
            {t("colorLut.resetAll")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={tool.isSubmitting}
            onClick={tool.closeAdvanced}
          >
            {tool.isReEdit ? t("colorLut.cancel") : t("colorLut.advanced.back")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="min-w-20"
            disabled={!tool.canApply}
            onClick={() => void tool.submit()}
          >
            {tool.isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t("colorLut.applying")}
              </>
            ) : (
              t("colorLut.apply")
            )}
          </Button>
        </div>
      </div>
    </>
  );
}
