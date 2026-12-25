"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { getImageProxyUrl, getOssImageResizeUrl } from "@canvas/lib/api/oss";
import type { ColorLutTool } from "@canvas/hooks/flow/node/useColorLutTools";
import {
  COLOR_LUT_PLAYBACK_MAX_LONG_EDGE,
  COLOR_LUT_PREVIEW_MAX_LONG_EDGE,
  resolveColorLutRenderSize,
  resolveDisplayedLongEdge,
} from "@canvas/lib/flow/colorLut";
import { cn } from "@canvas/lib/utils";

const DEFAULT_ASPECT = 16 / 9;

/**
 * 并排对比挂在节点外面，和调色面板同宽。
 * 节点卡片是 overflow-hidden，框内对半会把画面裁进节点比例里。
 */
export function ColorLutSplitStage({
  tool,
  videoRef,
  imageUrl,
  className,
  style,
  onAspectRatio,
}: {
  tool: ColorLutTool;
  videoRef?: RefObject<HTMLVideoElement | null>;
  imageUrl?: string;
  className?: string;
  style?: CSSProperties;
  onAspectRatio?: (aspect: number) => void;
}) {
  const t = useTranslations("flow");
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  const grade = tool.previewGrade;
  const lut = tool.previewLut;
  const showGrade = Boolean(lut) && !tool.isComparing;
  const percent = Math.round(grade.intensity * 100);
  const name = tool.previewPresetName;
  const afterText = !name
    ? t("colorLut.after")
    : percent >= 100
      ? t("colorLut.afterNamedFull", { name })
      : t("colorLut.afterNamed", { name, percent });

  useEffect(() => {
    onAspectRatio?.(aspect);
  }, [aspect, onAspectRatio]);

  useEffect(() => {
    if (tool.kind !== "image" || !imageUrl) return;
    let cancelled = false;
    const next = new Image();
    next.crossOrigin = "anonymous";
    next.onload = () => {
      if (cancelled || !next.naturalWidth || !next.naturalHeight) return;
      setImage(next);
      setAspect(next.naturalWidth / next.naturalHeight);
    };
    next.src = getImageProxyUrl(getOssImageResizeUrl(imageUrl, COLOR_LUT_PREVIEW_MAX_LONG_EDGE));
    return () => {
      cancelled = true;
    };
  }, [imageUrl, tool.kind]);

  useEffect(() => {
    if (tool.kind !== "video" || !videoRef) return;
    let stopped = false;
    let bound: HTMLVideoElement | null = null;
    let watch = 0;
    const publish = () => {
      const video = bound;
      if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;
      const next = video.videoWidth / video.videoHeight;
      setAspect((current) => (Math.abs(current - next) < 0.01 ? current : next));
    };
    const tick = () => {
      if (stopped) return;
      const current = videoRef.current;
      if (current !== bound) {
        bound?.removeEventListener("loadedmetadata", publish);
        bound = current;
        current?.addEventListener("loadedmetadata", publish);
        publish();
      }
      watch = window.requestAnimationFrame(tick);
    };
    tick();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(watch);
      bound?.removeEventListener("loadedmetadata", publish);
    };
  }, [tool.kind, videoRef]);

  return (
    <div className={className} style={style}>
      <style>{`
        @keyframes color-lut-split-in {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: none; }
        }
      `}</style>
      <div className="flex w-full gap-2 motion-safe:[animation:color-lut-split-in_350ms_cubic-bezier(0.22,0.9,0.25,1)]">
        <SplitCell aspect={aspect} label={t("colorLut.before")}>
          {tool.kind === "image" && image && <StillCanvas source={image} />}
          {tool.kind === "video" && videoRef && <VideoCanvas videoRef={videoRef} />}
        </SplitCell>
        <SplitCell aspect={aspect} label={afterText} dot>
          {tool.kind === "image" && image && <StillCanvas source={image} />}
          {tool.kind === "video" && videoRef && !showGrade && <VideoCanvas videoRef={videoRef} />}
          <GradeMirror active={showGrade} videoRef={videoRef} />
        </SplitCell>
      </div>
    </div>
  );
}

/** 复用节点上已经画好的调色画面，避免再开一份 WebGL。按格子的屏幕尺寸拷，不按原片分辨率。 */
function GradeMirror({
  active,
  videoRef,
}: {
  active: boolean;
  videoRef?: RefObject<HTMLVideoElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let watch = 0;
    let frameHandle: number | null = null;
    let bound: HTMLVideoElement | null = null;
    const copy = () => {
      const dst = canvasRef.current;
      if (!dst) return;
      const src = dst
        .closest(".react-flow__node")
        ?.querySelector<HTMLCanvasElement>("canvas[data-color-lut-grade]");
      if (!src || src.width === 0 || src.height === 0) return;
      const longEdge = resolveDisplayedLongEdge(
        dst,
        Math.max(src.width, src.height),
        COLOR_LUT_PLAYBACK_MAX_LONG_EDGE,
      );
      const size = resolveColorLutRenderSize(src.width, src.height, longEdge);
      if (dst.width !== size.width) dst.width = size.width;
      if (dst.height !== size.height) dst.height = size.height;
      const ctx = dst.getContext("2d");
      if (!ctx) return;
      try {
        ctx.drawImage(src, 0, 0, size.width, size.height);
      } catch {
        // 源画布被跨域污染时画不出来，清掉后露出底下的原图。
        ctx.clearRect(0, 0, dst.width, dst.height);
      }
    };
    const cancelFrame = () => {
      if (bound && frameHandle !== null) bound.cancelVideoFrameCallback(frameHandle);
      frameHandle = null;
    };
    const onVideoFrame = () => {
      if (stopped) return;
      frameHandle = null;
      copy();
      const video = videoRef?.current ?? null;
      if (video && video === bound && !video.paused && !video.ended) {
        frameHandle = video.requestVideoFrameCallback(onVideoFrame);
      }
    };
    // 播放时跟着视频帧抄。暂停时视频不再出帧，但换预设仍要更新右侧画面，所以继续用动画帧抄。
    const pump = () => {
      if (stopped) return;
      const video = videoRef?.current ?? null;
      const playing = Boolean(
        video && !video.paused && !video.ended && typeof video.requestVideoFrameCallback === "function",
      );
      if (playing && video) {
        if (bound !== video) {
          cancelFrame();
          bound = video;
        }
        if (frameHandle === null) frameHandle = video.requestVideoFrameCallback(onVideoFrame);
      } else {
        cancelFrame();
        bound = null;
        copy();
      }
      watch = window.requestAnimationFrame(pump);
    };
    pump();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(watch);
      cancelFrame();
    };
  }, [active, videoRef]);
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 z-[1] size-full object-contain",
        !active && "invisible",
      )}
    />
  );
}

function SplitCell({
  aspect,
  label,
  dot,
  children,
}: {
  aspect: number;
  label: string;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.07)]"
      style={{ aspectRatio: aspect }}
    >
      {children}
      <span className="pointer-events-none absolute left-2.5 top-2 z-10 flex items-center gap-1.5 rounded-md border border-white/10 bg-black/40 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-md">
        {dot && <i className="size-1.5 rounded-full bg-[#3cc6ec] shadow-[0_0_8px_rgba(60,198,236,0.8)]" />}
        {label}
      </span>
    </div>
  );
}

function StillCanvas({ source }: { source: HTMLImageElement }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source.naturalWidth) return;
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
  }, [source]);
  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 size-full object-contain" />;
}

function VideoCanvas({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stopped = false;
    let watch = 0;
    let frameHandle: number | null = null;
    let bound: HTMLVideoElement | null = null;
    const draw = () => {
      const video = bound;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth <= 0) return;
      const longEdge = resolveDisplayedLongEdge(
        canvas,
        Math.max(video.videoWidth, video.videoHeight),
        COLOR_LUT_PLAYBACK_MAX_LONG_EDGE,
      );
      const size = resolveColorLutRenderSize(video.videoWidth, video.videoHeight, longEdge);
      if (canvas.width !== size.width) canvas.width = size.width;
      if (canvas.height !== size.height) canvas.height = size.height;
      try {
        canvas.getContext("2d", { alpha: false })?.drawImage(video, 0, 0, size.width, size.height);
      } catch {
        // 跨域帧画不出来时留着空画布。
      }
    };
    const onFrame = () => {
      if (stopped || !bound) return;
      draw();
      frameHandle = bound.requestVideoFrameCallback(onFrame);
    };
    const unbind = () => {
      if (!bound) return;
      if (frameHandle !== null) bound.cancelVideoFrameCallback(frameHandle);
      frameHandle = null;
      bound.removeEventListener("loadeddata", draw);
      bound.removeEventListener("canplay", draw);
      bound = null;
    };
    const follow = () => {
      if (stopped) return;
      const current = videoRef.current;
      if (current !== bound) {
        unbind();
        bound = current;
        if (current) {
          current.addEventListener("loadeddata", draw);
          current.addEventListener("canplay", draw);
          draw();
          if (typeof current.requestVideoFrameCallback === "function") {
            frameHandle = current.requestVideoFrameCallback(onFrame);
          }
        }
      } else if (current && frameHandle === null && !current.paused) {
        draw();
      }
      watch = window.requestAnimationFrame(follow);
    };
    follow();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(watch);
      unbind();
    };
  }, [videoRef]);
  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 size-full object-contain" />;
}
