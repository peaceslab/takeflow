"use client";

import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { getImageProxyUrl, getOssImageResizeUrl } from "@canvas/lib/api/oss";
import type { ColorGradeRenderParams } from "@canvas/lib/flow/colorGrade";
import {
  COLOR_LUT_PLAYBACK_MAX_LONG_EDGE,
  COLOR_LUT_PREVIEW_MAX_LONG_EDGE,
  resolveColorLutRenderSize,
  resolveDisplayedLongEdge,
} from "@canvas/lib/flow/colorLut";
import type { ColorLutCompareMode } from "@canvas/hooks/flow/node/useColorLutTools";
import { createLutRenderer, type LutRenderer } from "@canvas/lib/lut/lutRenderer";
import type { CubeLut } from "@canvas/lib/lut/parseCube";
import { cn } from "@canvas/lib/utils";
import { NodeVideoTransport } from "@canvas/components/flow/NodeVideoTransport";

const COLOR_LUT_SPLIT_DEFAULT = 50;
const COLOR_LUT_SPLIT_KEY_STEP = 5;
/** 斜线两端相对中心的水平偏移，和原型的 TILT 一致。 */
const COLOR_LUT_DIAG_TILT = 9;
const COLOR_LUT_FADE_MS = 220;

const clampSplit = (value: number) => Math.min(Math.max(value, 0), 100);

function diagonalClipPath(split: number, tilt: number) {
  const top = split + tilt;
  const bottom = split - tilt;
  return `polygon(${top}% 0%, 100% 0%, 100% 100%, ${bottom}% 100%)`;
}

type ColorLutPreviewOverlayProps = {
  kind: "image" | "video";
  lut: CubeLut | null;
  grade: ColorGradeRenderParams;
  /** 按住「对比」时隐藏，露出下面的原图 */
  hidden?: boolean;
  imageUrl?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  compareMode?: ColorLutCompareMode;
  /** 当前预览的预设名。悬停时也可以和选中项不同。 */
  afterLabel?: string | null;
  /** 悬停的预设和已选不同，右下角显示「预览」。 */
  hovering?: boolean;
  /** 递增时分割线滑回中间。 */
  resetEpoch?: number;
  /** 高级弹窗自带播放条，画面上不再叠一层。 */
  showTransport?: boolean;
  /** 高级弹窗的预览框里，并排仍然画在框内。节点上的并排放到框外。 */
  embedSplit?: boolean;
  /** 并排时两格按素材比例排布，避免把宽图拉满后上下留黑。 */
  mediaAspect?: number;
  /** 双击画面时打开节点工具栏的全屏预览。擦除对比线时仍先复位分割线。 */
  onVideoDoubleClick?: () => void;
};

export function ColorLutPreviewOverlay({
  kind,
  lut,
  grade,
  hidden,
  imageUrl,
  videoRef,
  compareMode = "line",
  afterLabel,
  hovering = false,
  resetEpoch = 0,
  showTransport = true,
  embedSplit = false,
  mediaAspect = 16 / 9,
  onVideoDoubleClick,
}: ColorLutPreviewOverlayProps) {
  const t = useTranslations("flow");
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fadeCanvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<LutRenderer | null>(null);
  const appliedLutRef = useRef<CubeLut | null>(null);
  const paramsRef = useRef({ lut, grade });
  const fadeFrameRef = useRef(0);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [contextVersion, setContextVersion] = useState(0);
  const [split, setSplit] = useState(COLOR_LUT_SPLIT_DEFAULT);
  const [dragging, setDragging] = useState(false);
  const [idle, setIdle] = useState(false);
  const splitRef = useRef(COLOR_LUT_SPLIT_DEFAULT);
  const splitTargetRef = useRef(COLOR_LUT_SPLIT_DEFAULT);
  const splitEaseRef = useRef(0.2);
  const openingTilt = compareMode === "diag" ? COLOR_LUT_DIAG_TILT : 0;
  const tiltRef = useRef(openingTilt);
  const tiltTargetRef = useRef(openingTilt);
  const [tilt, setTilt] = useState(openingTilt);
  const arrowRef = useRef<SVGSVGElement>(null);
  const idleTimerRef = useRef(0);
  const splitLeftRef = useRef<HTMLCanvasElement | null>(null);
  const splitRightRef = useRef<HTMLCanvasElement | null>(null);
  const wipeOriginalRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    paramsRef.current = { lut, grade };
  }, [lut, grade]);

  // canvas 带 key={contextVersion}，版本变化时这里拿到的是新挂载的 canvas。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: LutRenderer;
    try {
      renderer = createLutRenderer(canvas);
    } catch {
      // StrictMode 二次执行时 canvas 的上下文已被上一轮 dispose 丢弃，只能换新 canvas。
      if (!canvas.getContext("webgl2")?.isContextLost()) return;
      const retry = window.requestAnimationFrame(() => setContextVersion((value) => value + 1));
      return () => window.cancelAnimationFrame(retry);
    }
    rendererRef.current = renderer;
    appliedLutRef.current = null;
    const onLost = (event: Event) => {
      event.preventDefault();
      rendererRef.current = null;
      setContextVersion((value) => value + 1);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      if (rendererRef.current === renderer) rendererRef.current = null;
      renderer.dispose();
    };
  }, [contextVersion]);

  useEffect(() => {
    if (kind !== "image" || !imageUrl) return;
    let cancelled = false;
    const next = new Image();
    next.crossOrigin = "anonymous";
    next.onload = () => {
      if (!cancelled) setImage(next);
    };
    next.src = getImageProxyUrl(getOssImageResizeUrl(imageUrl, COLOR_LUT_PREVIEW_MAX_LONG_EDGE));
    return () => {
      cancelled = true;
    };
  }, [imageUrl, kind]);

  const fadeFromCurrent = useCallback(() => {
    const src = canvasRef.current;
    const dst = fadeCanvasRef.current;
    if (!src || !dst || src.width === 0 || src.height === 0) return;
    if (dst.width !== src.width) dst.width = src.width;
    if (dst.height !== src.height) dst.height = src.height;
    const ctx = dst.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, dst.width, dst.height);
    ctx.drawImage(src, 0, 0);
    window.cancelAnimationFrame(fadeFrameRef.current);
    const started = performance.now();
    dst.style.opacity = "1";
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / COLOR_LUT_FADE_MS);
      dst.style.opacity = String(1 - progress);
      if (progress < 1) fadeFrameRef.current = window.requestAnimationFrame(step);
    };
    fadeFrameRef.current = window.requestAnimationFrame(step);
  }, []);

  useEffect(() => () => window.cancelAnimationFrame(fadeFrameRef.current), []);

  const draw = useCallback(() => {
    let frame: HTMLCanvasElement | null = null;
    if (kind === "video") {
      const video = videoRef?.current;
      if (video && video.readyState >= 2 && video.videoWidth) {
        frame = sampleVideoFrame(frameRef, video, canvasRef.current);
        // 原图和调色必须吃同一帧。竖线/斜线如果一边留着正在播的 video，
        // 另一边用晚一帧的画布，画面会沿着分割线断开。
        if (frame) {
          copyCanvasFrame(splitLeftRef.current, frame);
          copyCanvasFrame(splitRightRef.current, frame);
          copyCanvasFrame(wipeOriginalRef.current, frame);
        }
      }
    }
    const renderer = rendererRef.current;
    const { lut: currentLut, grade: currentGrade } = paramsRef.current;
    if (!renderer) return;
    if (!currentLut) {
      appliedLutRef.current = null;
      return;
    }
    try {
      if (appliedLutRef.current && appliedLutRef.current !== currentLut) {
        fadeFromCurrent();
      }
      if (appliedLutRef.current !== currentLut) {
        renderer.setLut(currentLut);
        appliedLutRef.current = currentLut;
      }
      if (kind === "image") {
        if (!image) return;
        const size = resolveColorLutRenderSize(
          image.naturalWidth,
          image.naturalHeight,
          COLOR_LUT_PREVIEW_MAX_LONG_EDGE,
        );
        renderer.render(image, size.width, size.height, currentGrade);
        return;
      }
      if (!frame) return;
      renderer.render(frame, frame.width, frame.height, currentGrade);
    } catch {
      // 非 CORS 安全的帧上传会抛 SecurityError；预览失败时露出原图即可。
    }
  }, [fadeFromCurrent, image, kind, videoRef]);

  useEffect(() => {
    draw();
  }, [draw, lut, grade, contextVersion, compareMode]);

  // video 元素可能晚于本组件挂载或被替换，每帧比对 ref，换了就重新挂监听。
  useEffect(() => {
    if (kind !== "video" || !videoRef) return;
    let stopped = false;
    let bound: HTMLVideoElement | null = null;
    let frameHandle: number | null = null;
    let watchHandle = 0;

    const onVideoFrame = () => {
      if (stopped || !bound) return;
      draw();
      frameHandle = bound.requestVideoFrameCallback(onVideoFrame);
    };
    // 节点里的 video 是 preload="metadata" 且暂停的，浏览器可能一直不解码首帧（readyState < 2）。
    // 改成 auto 并原地 seek 一次逼它出帧；0 处用极小偏移，避免 seek 到原位被浏览器跳过。
    // preload 不还原：React 只在 prop 变化时回写，留着 auto 只多缓冲，不影响其他工具。
    const primeFrame = () => {
      const video = bound;
      if (!video || video.readyState >= 2 || !video.paused) return;
      video.preload = "auto";
      if (video.readyState < 1) return;
      video.currentTime = video.currentTime > 0 ? video.currentTime : 0.001;
    };
    const unbind = () => {
      if (!bound) return;
      if (frameHandle !== null) bound.cancelVideoFrameCallback(frameHandle);
      frameHandle = null;
      bound.removeEventListener("loadedmetadata", primeFrame);
      bound.removeEventListener("loadeddata", draw);
      bound.removeEventListener("canplay", draw);
      bound.removeEventListener("seeked", draw);
      bound = null;
    };
    const bind = (video: HTMLVideoElement) => {
      bound = video;
      video.addEventListener("loadedmetadata", primeFrame);
      video.addEventListener("loadeddata", draw);
      video.addEventListener("canplay", draw);
      video.addEventListener("seeked", draw);
      if (typeof video.requestVideoFrameCallback === "function") {
        frameHandle = video.requestVideoFrameCallback(onVideoFrame);
      }
      primeFrame();
      draw();
    };
    const watch = () => {
      if (stopped) return;
      const current = videoRef.current;
      if (current !== bound) {
        unbind();
        if (current) bind(current);
      } else if (current && frameHandle === null && !current.paused) {
        draw();
      }
      watchHandle = window.requestAnimationFrame(watch);
    };
    watch();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(watchHandle);
      unbind();
    };
  }, [draw, kind, videoRef]);

  const [leavingWipe, setLeavingWipe] = useState(false);
  const glideTo = useCallback((value: number, ease = 0.2) => {
    splitTargetRef.current = clampSplit(value);
    splitEaseRef.current = ease;
  }, []);

  useEffect(() => {
    let frame = 0;
    const step = () => {
      const current = splitRef.current;
      const target = splitTargetRef.current;
      const next = current + (target - current) * splitEaseRef.current;
      const value = Math.abs(target - next) < 0.05 ? target : next;
      if (Math.abs(value - current) > 0.01) {
        splitRef.current = value;
        setSplit(value);
      }
      const tiltCurrent = tiltRef.current;
      const tiltTarget = tiltTargetRef.current;
      const tiltNext = tiltCurrent + (tiltTarget - tiltCurrent) * 0.16;
      const tiltValue = Math.abs(tiltTarget - tiltNext) < 0.05 ? tiltTarget : tiltNext;
      if (Math.abs(tiltValue - tiltCurrent) > 0.01) {
        tiltRef.current = tiltValue;
        setTilt(tiltValue);
      }
      const root = rootRef.current;
      const shownTilt = tiltRef.current;
      if (root && arrowRef.current && root.clientHeight > 0) {
        const angle =
          (-Math.atan2((2 * shownTilt) / 100 * root.clientWidth, root.clientHeight) * 180) / Math.PI;
        arrowRef.current.style.transform = `rotate(${angle}deg)`;
      }
      frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [compareMode]);

  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => setIdle(true), 1800);
  }, []);

  useEffect(() => () => window.clearTimeout(idleTimerRef.current), []);

  useEffect(() => {
    if (!resetEpoch) return;
    glideTo(COLOR_LUT_SPLIT_DEFAULT, 0.14);
  }, [glideTo, resetEpoch]);

  // 单张/并排进入竖线或斜线时，分割线从右侧滑到中间；回到单张时滑出左侧。
  const [lastMode, setLastMode] = useState(compareMode);
  if (lastMode !== compareMode) {
    const fromWipe = lastMode === "line" || lastMode === "diag";
    setLeavingWipe(fromWipe && compareMode === "single");
    if (!fromWipe && (compareMode === "line" || compareMode === "diag")) setSplit(100);
    setLastMode(compareMode);
  }
  const previousMode = useRef(compareMode);
  useLayoutEffect(() => {
    const previous = previousMode.current;
    if (previous === compareMode) return;
    previousMode.current = compareMode;
    const wasFlat = previous === "single" || previous === "split";
    const isWipe = compareMode === "line" || compareMode === "diag";
    const wasWipe = previous === "line" || previous === "diag";
    tiltTargetRef.current = compareMode === "diag" ? COLOR_LUT_DIAG_TILT : 0;
    if (wasFlat && isWipe) {
      splitRef.current = 100;
      splitTargetRef.current = COLOR_LUT_SPLIT_DEFAULT;
      splitEaseRef.current = 0.12;
    } else if (wasWipe && compareMode === "single") {
      splitTargetRef.current = -1;
      splitEaseRef.current = 0.12;
    }
  }, [compareMode]);

  const visible = !hidden && Boolean(lut);
  const wipe = compareMode === "line" || compareMode === "diag";
  const externalSplit = compareMode === "split" && !embedSplit;

  useEffect(() => {
    if (!wipe || !visible) return;
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      );
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? -COLOR_LUT_SPLIT_KEY_STEP : COLOR_LUT_SPLIT_KEY_STEP;
      glideTo(splitRef.current + delta, 0.35);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [glideTo, visible, wipe]);
  const gradedClass = cn(
    "pointer-events-none absolute inset-0 z-10 h-full w-full object-cover",
    (!visible || externalSplit) && "invisible",
  );
  // 只有竖线/斜线正在滑出时才保留裁切。单图直接挂上时分割位置仍是 50，不能当成退出动画。
  const exitingSingle = compareMode === "single" && split > 0 && leavingWipe;
  const gradedStyle =
    !(wipe || exitingSingle) || tilt > 0.05
      ? (wipe || exitingSingle) && tilt > 0.05
        ? { clipPath: diagonalClipPath(split, tilt) }
        : undefined
      : { clipPath: `inset(0 0 0 ${split}%)` };
  const afterText = formatAfterLabel(t, afterLabel, grade.intensity);
  const tagText = previewTagText(afterLabel, grade.intensity, t("colorLut.before"));
  // 没选预设时也要并排，和节点外的两格一样，右边先显示原图。
  const splitLayout = compareMode === "split" && embedSplit;

  const moveSplit = (clientX: number, clientY: number, ease: number) => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    const tiltOffset = tiltTargetRef.current * (1 - 2 * y);
    glideTo(x - tiltOffset, ease);
  };

  return (
    <div
      ref={rootRef}
      className={cn(
        "group absolute inset-0 z-10",
        splitLayout && "grid h-full w-full grid-cols-2 grid-rows-1 items-center gap-2 bg-black",
        (visible || hidden) && !externalSplit ? "nodrag nopan" : "pointer-events-none",
        wipe && visible && "cursor-ew-resize",
      )}
      onPointerDown={(event) => {
        if (!wipe || !visible) return;
        if ((event.target as HTMLElement).closest("[data-video-ctrl]")) return;
        event.stopPropagation();
        event.preventDefault();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 指针在按下瞬间已失效时只更新这一次位置。
        }
        setDragging(true);
        moveSplit(event.clientX, event.clientY, 0.16);
        wake();
      }}
      onPointerMove={(event) => {
        if (!wipe || !visible) return;
        wake();
        let captured = false;
        try {
          captured = event.currentTarget.hasPointerCapture(event.pointerId);
        } catch {
          captured = false;
        }
        if (!captured) return;
        event.stopPropagation();
        moveSplit(event.clientX, event.clientY, 0.35);
      }}
      onPointerUp={(event) => {
        let captured = false;
        try {
          captured = event.currentTarget.hasPointerCapture(event.pointerId);
        } catch {
          captured = false;
        }
        if (captured) {
          event.stopPropagation();
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            // 指针在松开时已经失效。
          }
        }
        setDragging(false);
      }}
      onDoubleClick={(event) => {
        const target = event.target;
        if (target instanceof Element && target.closest("[data-video-ctrl]")) return;
        if (wipe) {
          event.stopPropagation();
          glideTo(COLOR_LUT_SPLIT_DEFAULT, 0.14);
          return;
        }
        if (!onVideoDoubleClick) return;
        event.preventDefault();
        event.stopPropagation();
        onVideoDoubleClick();
      }}
    >
      {splitLayout && (
        <div
          className="pointer-events-none relative max-h-full w-full min-w-0 overflow-hidden rounded-xl bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.07)]"
          style={{ aspectRatio: mediaAspect }}
        >
          {kind === "image" && image && <OriginalStillPane source={image} />}
          {kind === "video" && videoRef && (
            <canvas
              ref={splitLeftRef}
              aria-hidden="true"
              className="absolute inset-0 size-full object-cover"
            />
          )}
          <PreviewLabel className="left-2.5 top-2">{t("colorLut.before")}</PreviewLabel>
        </div>
      )}
      <div
        className={cn(
          splitLayout
            ? "pointer-events-none relative max-h-full w-full min-w-0 overflow-hidden rounded-xl bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.07)]"
            : "pointer-events-none absolute inset-0",
        )}
        style={splitLayout ? { aspectRatio: mediaAspect } : undefined}
      >
        {splitLayout && kind === "image" && image && <OriginalStillPane source={image} />}
        {splitLayout && kind === "video" && videoRef && !visible && (
          <canvas
            ref={splitRightRef}
            aria-hidden="true"
            className="absolute inset-0 size-full object-cover"
          />
        )}
        {!splitLayout && wipe && kind === "video" && videoRef && (
          <canvas
            ref={wipeOriginalRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full object-cover"
          />
        )}
        <canvas
          key={contextVersion}
          ref={canvasRef}
          data-color-lut-grade=""
          aria-hidden="true"
          className={gradedClass}
          style={gradedStyle}
        />
        <canvas
          ref={fadeCanvasRef}
          aria-hidden="true"
          className={cn(gradedClass, "opacity-0")}
          style={gradedStyle}
        />
        {splitLayout && (
          <PreviewLabel className="left-2.5 top-2" dot>
            {afterText}
          </PreviewLabel>
        )}
        {visible && !splitLayout && !externalSplit && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/40 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/35 to-transparent" />
          </>
        )}
      </div>
      {(visible || hidden) && !externalSplit && (
        <div
          className={cn(
            "pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-black/55 px-4 py-2 text-xs text-[#e6e7ea] backdrop-blur-md transition-[opacity,scale] duration-200",
            hidden ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0",
          )}
        >
          {t("colorLut.compareHint")}
        </div>
      )}
      {visible && compareMode === "single" && (
        <div className="pointer-events-none absolute left-4 top-3.5 z-20 flex items-center gap-1.5 text-xs font-medium tracking-wide text-white">
          {afterLabel && <AccentDot />}
          <span>{tagText}</span>
        </div>
      )}
      {visible && hovering && !hidden && (
        <div
          className={cn(
            "pointer-events-none absolute right-3.5 z-20 rounded-md bg-black/45 px-2 py-0.5 text-[10px] tracking-wide text-[#d6d7db]",
            kind === "video" && showTransport ? "bottom-14" : "bottom-4",
          )}
        >
          {t("colorLut.previewBadge")}
        </div>
      )}
      {visible && <ColorLutSplitDivider
        split={split}
        tilt={wipe ? tilt : 0}
        hidden={!wipe}
        dragging={dragging}
        idle={idle}
        afterText={afterText}
        arrowRef={arrowRef}
        onSplitChange={(value) => glideTo(value, 0.2)}
      />}
      {(visible || externalSplit) && showTransport && kind === "video" && videoRef && (
        <NodeVideoTransport videoRef={videoRef} pauseOnUnmount />
      )}
    </div>
  );
}

function previewTagText(afterLabel: string | null | undefined, intensity: number, original: string) {
  if (!afterLabel) return original;
  const percent = Math.round(intensity * 100);
  return percent >= 100 ? afterLabel : `${afterLabel} · ${percent}%`;
}

function AccentDot() {
  return <i className="size-1.5 rounded-full bg-[#3cc6ec] shadow-[0_0_8px_rgba(60,198,236,0.8)]" />;
}

function PreviewLabel({
  children,
  className,
  dot,
  style,
}: {
  children: ReactNode;
  className?: string;
  dot?: boolean;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute z-20 flex items-center gap-1.5 whitespace-nowrap rounded-md border border-white/10 bg-black/40 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-md",
        className,
      )}
      style={style}
    >
      {dot && <AccentDot />}
      {children}
    </span>
  );
}

function formatAfterLabel(
  t: ReturnType<typeof useTranslations>,
  afterLabel: string | null | undefined,
  intensity: number,
) {
  if (!afterLabel) return t("colorLut.after");
  const percent = Math.round(intensity * 100);
  if (percent >= 100) return t("colorLut.afterNamedFull", { name: afterLabel });
  return t("colorLut.afterNamed", { name: afterLabel, percent });
}

function OriginalStillPane({ source }: { source: HTMLImageElement }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source.naturalWidth) return;
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
  }, [source]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 size-full object-cover"
    />
  );
}

function sampleVideoFrame(
  frameRef: { current: HTMLCanvasElement | null },
  video: HTMLVideoElement,
  display: HTMLCanvasElement | null,
) {
  const sourceLongEdge = Math.max(video.videoWidth, video.videoHeight);
  const playing = !video.paused && !video.ended;
  const cap = playing
    ? resolveDisplayedLongEdge(display, sourceLongEdge, COLOR_LUT_PLAYBACK_MAX_LONG_EDGE)
    : COLOR_LUT_PREVIEW_MAX_LONG_EDGE;
  const size = resolveColorLutRenderSize(video.videoWidth, video.videoHeight, cap);
  let frame = frameRef.current;
  if (!frame) {
    frame = document.createElement("canvas");
    frameRef.current = frame;
  }
  if (frame.width !== size.width) frame.width = size.width;
  if (frame.height !== size.height) frame.height = size.height;
  try {
    frame.getContext("2d", { alpha: false })?.drawImage(video, 0, 0, size.width, size.height);
  } catch {
    return null;
  }
  return frame;
}

function copyCanvasFrame(canvas: HTMLCanvasElement | null, frame: HTMLCanvasElement) {
  if (!canvas) return;
  if (canvas.width !== frame.width) canvas.width = frame.width;
  if (canvas.height !== frame.height) canvas.height = frame.height;
  canvas.getContext("2d", { alpha: false })?.drawImage(frame, 0, 0);
}

function ColorLutSplitDivider({
  split,
  tilt,
  hidden,
  dragging,
  idle,
  afterText,
  arrowRef,
  onSplitChange,
}: {
  split: number;
  tilt: number;
  hidden?: boolean;
  dragging: boolean;
  idle: boolean;
  afterText: string;
  arrowRef: RefObject<SVGSVGElement | null>;
  onSplitChange: (value: number) => void;
}) {
  const t = useTranslations("flow");
  const top = split + tilt;
  const bottom = split - tilt;
  const fade = (distance: number) => Math.max(0, Math.min(1, (distance - 6) / 14));
  const leftOpacity = fade(Math.min(top, bottom));
  const rightOpacity = fade(100 - Math.max(top, bottom));

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 z-20 transition-opacity duration-300",
        hidden && "opacity-0",
      )}
    >
      <PreviewLabel className="left-3.5 top-3.5 transition-opacity duration-300" style={{ opacity: leftOpacity }}>
        {t("colorLut.before")}
      </PreviewLabel>
      <PreviewLabel className="right-3.5 top-3.5" dot style={{ opacity: rightOpacity }}>
        {afterText}
      </PreviewLabel>
      <svg
        className={cn(
          "pointer-events-none absolute inset-0 z-20 size-full",
          dragging && "drop-shadow-[0_0_6px_rgba(255,255,255,0.55)]",
        )}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line className="sh" x1={top} y1="0" x2={bottom} y2="100" stroke="rgba(0,0,0,0.18)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        <line x1={top} y1="0" x2={bottom} y2="100" stroke="#fff" strokeWidth={dragging ? 1 : 0.6} vectorEffect="non-scaling-stroke" />
      </svg>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("colorLut.splitHandle")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(split)}
        aria-hidden={hidden || undefined}
        tabIndex={hidden ? -1 : 0}
        className="nodrag nopan pointer-events-none absolute top-1/2 z-20 outline-none"
        style={{ left: `${split}%` }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === "ArrowLeft" ? -COLOR_LUT_SPLIT_KEY_STEP : COLOR_LUT_SPLIT_KEY_STEP;
          onSplitChange(clampSplit(split + delta));
        }}
      >
        <span
          className={cn(
            "flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[1.5px] border-white/90 bg-black/40 text-white shadow-[0_6px_20px_rgba(0,0,0,0.45)] backdrop-blur-md transition-transform",
            idle && !dragging && "scale-[0.78] opacity-55",
            dragging && "scale-[1.12] bg-white/20",
          )}
        >
          <svg ref={arrowRef} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 7l-5 5 5 5" />
            <path d="M15 7l5 5-5 5" />
          </svg>
        </span>
      </div>
    </div>
  );
}
