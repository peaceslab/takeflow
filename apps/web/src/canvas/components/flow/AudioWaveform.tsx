import { useRef, useState, useEffect } from "react";
import WavesurferPlayer from "@wavesurfer/react";
import type WaveSurfer from "wavesurfer.js";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { Play, Pause } from "lucide-react";
import { Button } from "@canvas/components/ui/button";

type AudioWaveformProps = {
  src: string;
  selected?: boolean;
  className?: string;
  barCount?: number;
  barColor?: string;
  barWidth?: number;
  barGap?: number;
  onLoaded?: () => void;
  /** 为 false 时只显示波形，不显示底部播放/时间条（如项目列表卡片封面） */
  showPlayerControls?: boolean;
  /** 波形就绪后自动播放。浏览器拦截时仍可点播放按钮 */
  autoPlay?: boolean;
};

export function AudioWaveform({
  src,
  className = "",
  barColor,
  onLoaded,
  showPlayerControls = true,
  autoPlay = false,
}: AudioWaveformProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [wavesurfer, setWavesurfer] = useState<WaveSurfer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [waveHeight, setWaveHeight] = useState(showPlayerControls ? 160 : 40);
  const [waveColor, setWaveColor] = useState<string>("rgba(255,255,255,0.28)");
  const [progressColor, setProgressColor] = useState<string>("rgba(255,255,255,0.82)");
  const [cursorColor, setCursorColor] = useState<string>("rgba(255,255,255,0.45)");
  const triedFallbackRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);

  const cleanSrc = (src || "").trim();
  const activeSrc = resolvedSrc ?? cleanSrc;
  const compact = waveHeight < 72;

  const ensureAccessibleSrc = async () => {
    if (triedFallbackRef.current) return;
    triedFallbackRef.current = true;
    try {
      const accessible = await getOssAccessibleUrl(cleanSrc);
      if (accessible && accessible !== cleanSrc) {
        setResolvedSrc(accessible);
      }
    } catch {}
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const handleReady = (ws: WaveSurfer) => {
    setWavesurfer(ws);
    setDuration(ws.getDuration());
    onLoaded?.();
    if (autoPlay) {
      void ws.play().catch(() => {});
    }

    ws.on("play", () => setIsPlaying(true));
    ws.on("pause", () => setIsPlaying(false));
    ws.on("timeupdate", (time) => setCurrentTime(time));
    ws.on("finish", () => setIsPlaying(false));
  };

  const handleError = () => {
    void ensureAccessibleSrc();
  };

  const handlePlayPause = () => {
    if (wavesurfer) {
      wavesurfer.playPause();
    }
  };

  useEffect(() => {
    const waveEl = waveRef.current;
    if (!waveEl) return;

    const updateHeight = () => {
      setWaveHeight(Math.max(24, waveEl.clientHeight));
    };

    const resolveBarColor = (): string => {
      if (barColor) return barColor;

      if (typeof window !== "undefined") {
        const root = document.documentElement;
        const computedStyle = getComputedStyle(root);
        const primaryValue = computedStyle.getPropertyValue("--primary").trim();

        if (primaryValue) {
          if (
            !primaryValue.startsWith("#") &&
            !primaryValue.startsWith("hsl") &&
            !primaryValue.startsWith("rgb")
          ) {
            return `hsl(${primaryValue})`;
          }
          return primaryValue;
        }

        const primaryForeground = computedStyle
          .getPropertyValue("--primary-foreground")
          .trim();
        if (
          primaryForeground &&
          !primaryForeground.startsWith("#") &&
          !primaryForeground.startsWith("hsl") &&
          !primaryForeground.startsWith("rgb")
        ) {
          return `hsl(${primaryForeground})`;
        }
      }

      return "#3b82f6";
    };

    const updateColors = () => {
      if (!barColor) {
        setWaveColor("rgba(228, 228, 231, 0.38)");
        setProgressColor("rgba(244, 244, 245, 0.92)");
        setCursorColor("rgba(255, 255, 255, 0.5)");
        return;
      }
      const color = resolveBarColor();
      setWaveColor(color);
      setProgressColor(color);
      setCursorColor(color);
    };

    updateHeight();
    updateColors();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(waveEl);
    return () => observer.disconnect();
  }, [barColor]);

  useEffect(() => {
    if (!wavesurfer) return;

    const interval = setInterval(() => {
      if (isPlaying) {
        setCurrentTime(wavesurfer.getCurrentTime());
      }
    }, 100);

    return () => clearInterval(interval);
  }, [wavesurfer, isPlaying]);

  if (!cleanSrc) {
    return (
      <div className={`absolute inset-0 bg-background ${className}`} />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 overflow-hidden bg-[#101012] ${className}`}
    >
      {showPlayerControls ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.055),transparent_68%)]"
        />
      ) : null}

      <div
        ref={waveRef}
        className={
          showPlayerControls
            ? "absolute inset-x-3 top-3 bottom-9"
            : "absolute inset-x-1.5 inset-y-1.5"
        }
      >
        <WavesurferPlayer
          url={activeSrc}
          height={waveHeight}
          waveColor={waveColor}
          progressColor={progressColor}
          cursorColor={cursorColor}
          cursorWidth={showPlayerControls ? 1 : 0}
          barWidth={compact ? 2 : 3}
          barGap={compact ? 2 : 3}
          barRadius={compact ? 2 : 3}
          barHeight={compact ? 0.82 : 0.64}
          barMinHeight={compact ? 2 : 4}
          normalize={true}
          interact={false}
          hideScrollbar={true}
          mediaControls={false}
          onReady={handleReady}
          onError={handleError}
        />
      </div>

      {showPlayerControls ? (
        <div className="absolute bottom-2.5 left-0 right-0 z-10 mx-auto flex w-max max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-black/55 px-2.5 py-1 shadow-sm backdrop-blur-md">
          <Button
            variant="ghost"
            size="sm"
            onClick={handlePlayPause}
            className="h-6 w-6 shrink-0 p-0 text-white/90 hover:bg-white/10 hover:text-white"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </Button>
          <span className="shrink-0 pr-1 font-mono text-[11px] tracking-wide text-white/55">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
