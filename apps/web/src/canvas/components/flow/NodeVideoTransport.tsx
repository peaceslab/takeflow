"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { useTranslations } from "next-intl";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { cn } from "@canvas/lib/utils";

function formatClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  return `${String(minutes).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

export function NodeVideoTransport({
  videoRef,
  pauseOnUnmount = false,
  onBeforePlay,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** 调色预览关掉时停掉由这里开始的播放 */
  pauseOnUnmount?: boolean;
  /** 节点视频在点击播放前才挂上地址 */
  onBeforePlay?: () => void;
}) {
  const t = useTranslations("flow");
  const startedRef = useRef(false);
  const lastVolumeRef = useRef(1);
  const [paused, setPaused] = useState(true);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const [volumeHover, setVolumeHover] = useState(false);
  const [volumeDrag, setVolumeDrag] = useState(false);
  const [ratio, setRatio] = useState(0);
  const [duration, setDuration] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const pendingStartRef = useRef<(() => void) | null>(null);
  const volumeOpen = volumeHover || volumeDrag;

  useEffect(() => {
    let bound: HTMLVideoElement | null = null;
    const update = () => {
      const video = bound;
      if (!video) return;
      setPaused(video.paused || video.ended);
      setMuted(video.muted);
      setVolume(video.volume);
      if (!video.muted && video.volume > 0) lastVolumeRef.current = video.volume;
      const nextDuration = Number.isFinite(video.duration) ? video.duration : 0;
      setDuration(nextDuration);
      const pending = pendingSeekRef.current;
      if (pending != null && nextDuration > 0) {
        pendingSeekRef.current = null;
        const time = pending * nextDuration;
        if (Math.abs(video.currentTime - time) > 0.01) video.currentTime = time;
        setRatio(pending);
        setDuration(nextDuration);
        return;
      }
      if (scrubbingRef.current) return;
      setRatio(nextDuration > 0 ? Math.min(1, Math.max(0, video.currentTime / nextDuration)) : 0);
    };
    const bind = () => {
      const current = videoRef.current;
      if (current === bound) return;
      if (bound && pendingStartRef.current) {
        bound.removeEventListener("loadedmetadata", pendingStartRef.current);
        pendingStartRef.current = null;
      }
      bound?.removeEventListener("timeupdate", update);
      bound?.removeEventListener("loadedmetadata", update);
      bound?.removeEventListener("play", update);
      bound?.removeEventListener("pause", update);
      bound?.removeEventListener("ended", update);
      bound?.removeEventListener("volumechange", update);
      bound = current;
      bound?.addEventListener("timeupdate", update);
      bound?.addEventListener("loadedmetadata", update);
      bound?.addEventListener("play", update);
      bound?.addEventListener("pause", update);
      bound?.addEventListener("ended", update);
      bound?.addEventListener("volumechange", update);
      update();
    };
    bind();
    const timer = window.setInterval(bind, 500);
    return () => {
      window.clearInterval(timer);
      if (bound && pendingStartRef.current) {
        bound.removeEventListener("loadedmetadata", pendingStartRef.current);
        pendingStartRef.current = null;
      }
      if (pauseOnUnmount && startedRef.current && bound && !bound.paused) bound.pause();
      startedRef.current = false;
      bound?.removeEventListener("timeupdate", update);
      bound?.removeEventListener("loadedmetadata", update);
      bound?.removeEventListener("play", update);
      bound?.removeEventListener("pause", update);
      bound?.removeEventListener("ended", update);
      bound?.removeEventListener("volumechange", update);
    };
  }, [pauseOnUnmount, videoRef]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    startedRef.current = true;
    onBeforePlay?.();
    if (pendingStartRef.current) {
      video.removeEventListener("loadedmetadata", pendingStartRef.current);
      pendingStartRef.current = null;
    }
    const start = () => {
      if (pendingStartRef.current === start) {
        video.removeEventListener("loadedmetadata", start);
        pendingStartRef.current = null;
      }
      if (video.ended) video.currentTime = 0;
      // 节点视频默认只拉元数据，readyState 会停在 1，canplay 不会来。
      // 在这次点击里直接 play()，浏览器才会继续下载画面。
      video.preload = "auto";
      void video.play().catch(() => {
        startedRef.current = false;
      });
    };
    if (video.currentSrc || video.getAttribute("src")) {
      start();
      return;
    }
    // 地址要等这次点击触发的渲染才挂上，元数据一到就播。
    pendingStartRef.current = start;
    video.addEventListener("loadedmetadata", start);
  };

  const toggleMuted = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted || video.volume === 0) {
      const next = lastVolumeRef.current > 0 ? lastVolumeRef.current : 1;
      video.volume = next;
      video.muted = false;
    } else {
      lastVolumeRef.current = video.volume;
      video.muted = true;
    }
    setMuted(video.muted);
    setVolume(video.volume);
  };

  const updateVolume = (nextVolume: number) => {
    const video = videoRef.current;
    if (!video) return;
    const next = Math.min(1, Math.max(0, nextVolume));
    video.volume = next;
    video.muted = next === 0;
    if (next > 0) lastVolumeRef.current = next;
    setVolume(next);
    setMuted(next === 0);
  };

  const ratioFromClientX = useCallback((clientX: number) => {
    const rect = progressRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const seekToRatio = useCallback((nextRatio: number) => {
    const video = videoRef.current;
    const length = video && Number.isFinite(video.duration) ? video.duration : 0;
    setRatio(nextRatio);
    if (!video || length <= 0) {
      pendingSeekRef.current = nextRatio;
      return;
    }
    pendingSeekRef.current = null;
    const time = nextRatio * length;
    if (Math.abs(video.currentTime - time) > 0.01) video.currentTime = time;
    setDuration(length);
  }, [videoRef]);

  const pauseForSeek = useCallback(() => {
    const video = videoRef.current;
    if (video && !video.paused) video.pause();
  }, [videoRef]);

  const finishScrub = useCallback((clientX: number, pointerId?: number) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubbing(false);
    const nextRatio = ratioFromClientX(clientX);
    setHoverRatio(nextRatio);
    seekToRatio(nextRatio);
    const bar = progressRef.current;
    if (pointerId != null && bar?.hasPointerCapture(pointerId)) {
      bar.releasePointerCapture(pointerId);
    }
  }, [ratioFromClientX, seekToRatio]);

  const onProgressPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.preventDefault();
    scrubbingRef.current = true;
    pauseForSeek();
    setScrubbing(true);
    const nextRatio = ratioFromClientX(event.clientX);
    setHoverRatio(nextRatio);
    seekToRatio(nextRatio);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 指针在按下瞬间失效时，松手仍由 window 监听收尾。
    }
  };

  const onProgressPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const nextRatio = ratioFromClientX(event.clientX);
    setHoverRatio(nextRatio);
    if (!scrubbingRef.current) return;
    event.stopPropagation();
    seekToRatio(nextRatio);
  };

  const endProgressScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    event.stopPropagation();
    finishScrub(event.clientX, event.pointerId);
  };

  const onProgressKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const video = videoRef.current;
    const length = video && Number.isFinite(video.duration) ? video.duration : duration;
    if (length <= 0) return;
    pauseForSeek();
    const current = ratio * length;
    const step = Math.min(1, length);
    const time =
      event.key === "ArrowLeft"
        ? Math.max(0, current - step)
        : event.key === "ArrowRight"
          ? Math.min(length, current + step)
          : event.key === "Home"
            ? 0
            : length;
    seekToRatio(time / length);
  };

  useEffect(() => {
    if (!scrubbing) return;
    const end = (event: PointerEvent) => finishScrub(event.clientX, event.pointerId);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [finishScrub, scrubbing]);

  useEffect(() => {
    if (!volumeDrag) return;
    const end = () => setVolumeDrag(false);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [volumeDrag]);

  const currentLabel = formatClock(ratio * duration);
  const durationLabel = formatClock(duration);
  const valueText = `${currentLabel} / ${durationLabel}`;

  return (
    <>
      <div
        data-video-ctrl=""
        data-open={volumeDrag ? "" : undefined}
        data-scrubbing={scrubbing ? "" : undefined}
        data-playing={paused ? undefined : ""}
        className="node-video-transport nodrag nopan absolute inset-x-3 bottom-2.5 z-30 flex h-9.5 cursor-default items-center gap-3 rounded-xl border border-white/10 bg-black/55 pl-2 pr-3 text-white"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="flex size-6.5 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-white/10"
          aria-label={paused ? t("colorLut.play") : t("colorLut.pause")}
          onClick={(event) => {
            event.stopPropagation();
            togglePlay();
          }}
        >
          {paused ? (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
              <path d="M7 4l13 8-13 8z" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          )}
        </button>
        <span className="shrink-0 font-sans text-xs tabular-nums text-[#e6e7ea]">{currentLabel}</span>
        <div
          ref={progressRef}
          data-video-ctrl=""
          data-scrubbing={scrubbing ? "" : undefined}
          role="slider"
          tabIndex={0}
          aria-label={t("colorLut.seek")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(ratio * 100)}
          aria-valuetext={valueText}
          className="node-video-progress nodrag nopan nokey relative flex h-5 min-w-0 flex-1 cursor-pointer touch-none items-center"
          onPointerDown={onProgressPointerDown}
          onPointerMove={onProgressPointerMove}
          onPointerUp={endProgressScrub}
          onPointerCancel={endProgressScrub}
          onKeyDown={onProgressKeyDown}
          onPointerLeave={() => {
            if (!scrubbingRef.current) setHoverRatio(null);
          }}
          onDoubleClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <div className="node-video-progress-track relative w-full rounded-full bg-white/30">
            <div className="h-full rounded-full bg-white" style={{ width: `${ratio * 100}%` }} />
          </div>
          <div className="node-video-progress-knob" style={{ left: `${ratio * 100}%` }} />
          <div
            className="node-video-progress-tip"
            style={{ left: `${(hoverRatio ?? ratio) * 100}%` }}
          >
            {formatClock((hoverRatio ?? ratio) * duration)}
          </div>
        </div>
        <span className="shrink-0 font-sans text-xs tabular-nums text-[#e6e7ea]">{durationLabel}</span>
        <div
          className="relative shrink-0"
          onPointerEnter={() => setVolumeHover(true)}
          onPointerLeave={() => setVolumeHover(false)}
        >
          <div
            className={cn(
              "absolute bottom-full left-1/2 z-10 flex -translate-x-1/2 flex-col items-center pb-1.5 transition-opacity",
              volumeOpen ? "opacity-100" : "pointer-events-none opacity-0",
            )}
          >
            <div className="flex h-20 w-7 items-center justify-center rounded-full border border-white/10 bg-black/55 py-2 backdrop-blur-lg">
              <SliderPrimitive.Root
                className="relative flex h-full w-4 touch-none select-none items-center justify-center"
                value={[muted || volume === 0 ? 0 : volume]}
                min={0}
                max={1}
                step={0.01}
                orientation="vertical"
                aria-label={t("colorLut.volume")}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  setVolumeDrag(true);
                }}
                onValueChange={([nextVolume]) => updateVolume(nextVolume)}
              >
                <SliderPrimitive.Track className="relative h-full w-0.5 overflow-hidden rounded-full bg-white/25">
                  <SliderPrimitive.Range className="absolute w-full bg-white" />
                </SliderPrimitive.Track>
                <SliderPrimitive.Thumb className="block size-2.5 rounded-full bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70" />
              </SliderPrimitive.Root>
            </div>
          </div>
          <button
            type="button"
            className="flex size-6.5 cursor-pointer items-center justify-center rounded-md hover:bg-white/10"
            aria-label={muted || volume === 0 ? t("colorLut.unmute") : t("colorLut.mute")}
            aria-pressed={!muted && volume > 0}
            onClick={(event) => {
              event.stopPropagation();
              toggleMuted();
            }}
          >
            {muted || volume === 0 ? <VolumeOffIcon /> : <VolumeOnIcon />}
          </button>
        </div>
      </div>
      <div className="node-video-progress-thin" aria-hidden="true">
        <i style={{ width: `${ratio * 100}%` }} />
      </div>
    </>
  );
}

function VolumeOffIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#fff"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11 5L6 9H3v6h3l5 4z" fill="#fff" />
      <path d="M22 9l-6 6M16 9l6 6" />
    </svg>
  );
}

function VolumeOnIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#fff"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11 5L6 9H3v6h3l5 4z" fill="#fff" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}
