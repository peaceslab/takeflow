import { useNodeInViewport } from "@canvas/hooks/flow/useNodeInViewport";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getOssAccessibleUrl,
  getOssImageResizeUrl,
  getOssVideoPosterUrl,
} from "@canvas/lib/api/oss";
import { acquireMediaLoadSlot } from "@canvas/lib/flow/mediaLoadLimiter";
import { AudioWaveform } from "./AudioWaveform";
import { NodeVideoTransport } from "./NodeVideoTransport";

type CanvasMediaProps = {
  nodeId: string;
  type: "image" | "video" | "audio";
  src: string;
  alt: string;
  selected?: boolean;
  className?: string;
  poster?: string;
  /** 外部需要读取 video 元素时传入（如字幕擦除框选需要 videoWidth/videoHeight） */
  mediaRef?: React.RefObject<HTMLVideoElement | null>;
  /** 擦除模式等需要立刻挂 src 读 metadata，不能等 hover */
  eager?: boolean;
  /** 为 true 时不再补 opacity-100，让调用方的 opacity-0 生效 */
  conceal?: boolean;
  /** 双击视频时打开工具栏的全屏预览 */
  onVideoDoubleClick?: () => void;
};

export function CanvasMedia({
  nodeId,
  type,
  src,
  alt,
  selected = false,
  className = "w-full h-full object-cover",
  poster,
  mediaRef,
  eager = false,
  conceal = false,
  onVideoDoubleClick,
}: CanvasMediaProps) {
  const isVisible = useNodeInViewport(nodeId, selected ? 240 : 0);
  const [hasActivated, setHasActivated] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [hasLoadSlot, setHasLoadSlot] = useState(false);
  /** resize 失败（含 >20MB）后改走原图，避免公网 URL onError 无实质降级导致裂图 */
  const [forceOriginal, setForceOriginal] = useState(false);
  const [isVideoHovered, setIsVideoHovered] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [userIntendedPlay, setUserIntendedPlay] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mutedSrcRef = useRef("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const triedFallbackRef = useRef(false);
  const releaseSlotRef = useRef<(() => void) | null>(null);
  const hasLoadedRef = useRef(false);

  const cleanSrc = useMemo(() => (src || "").trim(), [src]);
  const activeSrc = resolvedSrc ?? cleanSrc;

  useEffect(() => {
    if (type === "video" && videoRef.current && !isVisible) {
      videoRef.current.pause();
    }
  }, [type, isVisible]);

  useEffect(() => {
    triedFallbackRef.current = false;
    hasLoadedRef.current = false;
    queueMicrotask(() => {
      setResolvedSrc(null);
      setHasActivated(false);
      setHasLoaded(false);
      setHasLoadSlot(false);
      setForceOriginal(false);
      setUserIntendedPlay(false);
    });
  }, [cleanSrc]);

  useEffect(() => {
    if (hasActivated) return;
    if (!eager && !isVisible) return;
    queueMicrotask(() => {
      setHasActivated(true);
    });
  }, [eager, hasActivated, isVisible]);

  // 图片出图并发：可见才排队；cancel 会 dequeue；已加载再进视口不占槽
  useEffect(() => {
    let cancelled = false;
    const setSlot = (value: boolean) => {
      queueMicrotask(() => {
        if (!cancelled) setHasLoadSlot(value);
      });
    };
    if (type !== "image") {
      setSlot(true);
      return () => {
        cancelled = true;
      };
    }
    const wantsSlot = eager || isVisible;
    if (!wantsSlot) {
      releaseSlotRef.current?.();
      releaseSlotRef.current = null;
      setSlot(false);
      return () => {
        cancelled = true;
      };
    }

    if (hasLoadedRef.current) {
      setSlot(true);
      return () => {
        cancelled = true;
      };
    }

    let alive = true;
    const handle = acquireMediaLoadSlot();
    void handle.promise.then((release) => {
      if (!alive) {
        release();
        return;
      }
      releaseSlotRef.current = release;
      setHasLoadSlot(true);
    });

    return () => {
      cancelled = true;
      alive = false;
      handle.cancel();
      releaseSlotRef.current = null;
    };
  }, [type, eager, isVisible, cleanSrc]);

  const showSkeleton = type === "video" ? false : isVisible && !hasLoaded;
  const renderSrc = hasActivated ? activeSrc : undefined;
  const mountMedia = eager || hasActivated;
  const mountImage = mountMedia && hasLoadSlot;
  const imageSrc = forceOriginal
    ? activeSrc
    : renderSrc
      ? getOssImageResizeUrl(renderSrc, 800)
      : undefined;
  // 擦除框选时 video 必须 pointer-events-none，避免原生层挡住 overlay
  const shouldDisablePointerEvents =
    !isVisible ||
    eager ||
    (type === "video" && !selected && !isVideoHovered);
  const mediaClassName = `${className} ${
    conceal
      ? ""
      : type === "video"
        ? "opacity-100"
        : `transition-opacity duration-200 ${hasLoaded && isVisible ? "opacity-100" : "opacity-0"}`
  }${shouldDisablePointerEvents ? " pointer-events-none" : ""}`;

  useEffect(() => {
    if (!renderSrc) return;

    // 注释掉音频选择时的重新加载，测试是否能选择显示
    if (type === "audio" && audioRef.current) {
      try {
        audioRef.current.load();
      } catch {}
    }
  }, [type, renderSrc]);

  if (!cleanSrc) {
    return <div aria-label={alt} className="absolute inset-0 bg-background" />;
  }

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

  if (type === "video") {
    if (!mountMedia) {
      return <div aria-label={alt} className="absolute inset-0" />;
    }
    // 动态生成 poster（如果有传 poster 则优先用传的，否则用视频截帧，默认宽 800）
    const generatedPoster = getOssVideoPosterUrl(cleanSrc, 800);
    // 本地上传等非 OSS 地址截不了帧，poster 会退回成视频地址本身，只能挂上视频用首帧当封面
    const hasPoster = Boolean(poster) || generatedPoster !== cleanSrc;
    const videoPoster = hasPoster ? poster || generatedPoster : undefined;

    const shouldAttachSrc =
      eager ||
      userIntendedPlay ||
      (isVisible && (!hasPoster || selected || isVideoHovered));
    const videoSrc =
      hasPoster || activeSrc.includes("#") ? activeSrc : `${activeSrc}#t=0.1`;

    return (
      <div
        aria-label={alt}
        className="group absolute inset-0"
        onMouseEnter={() => setIsVideoHovered(true)}
        onMouseLeave={() => setIsVideoHovered(false)}
        onDoubleClick={(event) => {
          if (!onVideoDoubleClick || eager) return;
          const target = event.target;
          if (target instanceof Element && target.closest("[data-video-ctrl]")) return;
          event.preventDefault();
          event.stopPropagation();
          onVideoDoubleClick();
        }}
      >
        <video
          ref={(el) => {
            videoRef.current = el;
            if (mediaRef) mediaRef.current = el;
            if (el && mutedSrcRef.current !== cleanSrc) {
              el.muted = true;
              mutedSrcRef.current = cleanSrc;
            }
          }}
          preload={eager || hasActivated ? "metadata" : "none"}
          playsInline
          crossOrigin="anonymous"
          draggable={false}
          className={mediaClassName}
          poster={eager || hasActivated ? videoPoster : undefined}
          onDragStart={(e) => e.preventDefault()}
          onLoadedMetadata={() => setHasLoaded(true)}
          onLoadedData={() => setHasLoaded(true)}
          onCanPlay={() => setHasLoaded(true)}
          onError={() => {
            void ensureAccessibleSrc();
          }}
          src={shouldAttachSrc ? videoSrc : undefined}
          onPlay={() => setUserIntendedPlay(true)}
        />
        {!eager ? (
          <NodeVideoTransport
            videoRef={videoRef}
            onBeforePlay={() => setUserIntendedPlay(true)}
          />
        ) : null}
      </div>
    );
  }

  if (type === "audio") {
    return (
      <div aria-label={alt} className="absolute inset-0">
        {showSkeleton ? (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none bg-muted animate-pulse"
          />
        ) : null}
        {renderSrc && hasActivated ? (
          <AudioWaveform
            src={renderSrc}
            selected={selected && isVisible}
            className={mediaClassName}
            onLoaded={() => setHasLoaded(true)}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div aria-label={alt} className="absolute inset-0">
      {showSkeleton ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-muted animate-pulse"
        />
      ) : null}
      {mountImage && imageSrc ? (
        <img
          src={imageSrc}
          alt={alt}
          loading={isVisible ? "eager" : "lazy"}
          className={`absolute inset-0 ${mediaClassName}`}
          draggable={false}
          onLoad={() => {
            if (hasActivated) {
              hasLoadedRef.current = true;
              setHasLoaded(true);
            }
            // 加载完成后释放名额，让排队中的其它图开始拉
            releaseSlotRef.current?.();
            releaseSlotRef.current = null;
          }}
          onError={() => {
            releaseSlotRef.current?.();
            releaseSlotRef.current = null;
            // resize 和原图地址不同才降级。已经是原图时地址不会变，直接换签名地址。
            if (imageSrc !== activeSrc) {
              setForceOriginal(true);
              return;
            }
            void ensureAccessibleSrc();
          }}
        />
      ) : null}
    </div>
  );
}
