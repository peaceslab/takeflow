"use client";
import { useEffect, type RefObject } from "react";
import { useReactFlow } from "@xyflow/react";
import { shouldExitSubtitleEraseOnEscape } from "@canvas/lib/flow/subtitleErase";
import type { useSubtitleEraseTools } from "@canvas/hooks/flow/node/useSubtitleEraseTools";
import type { useVideoClipTools } from "@canvas/hooks/flow/node/useVideoClipTools";
import type { useVideoEnhanceTools } from "@canvas/hooks/flow/node/useVideoEnhanceTools";
import type { useVideoInterpolationTools } from "@canvas/hooks/flow/node/useVideoInterpolationTools";

export function useVideoToolLifecycle({
  id,
  selected,
  subtitleErase,
  videoEnhance,
  videoInterpolation,
  videoClip,
  isColorLutMode,
  subtitleEraseVideoRef,
}: {
  id: string;
  selected: boolean;
  subtitleErase: ReturnType<typeof useSubtitleEraseTools>;
  videoEnhance: ReturnType<typeof useVideoEnhanceTools>;
  videoInterpolation: ReturnType<typeof useVideoInterpolationTools>;
  videoClip: ReturnType<typeof useVideoClipTools>;
  isColorLutMode: boolean;
  subtitleEraseVideoRef: RefObject<HTMLVideoElement | null>;
}) {
  const { setNodes } = useReactFlow();
  const {
    isVideoClipMode,
    isSubmitting: isVideoClipSubmitting,

    range: videoClipRange,
    playhead: videoClipPlayhead,
    isPlaying: isVideoClipPlaying,
    close: closeVideoClip,
    setPlayhead: setVideoClipPlayhead,
  } = videoClip;
  const { isSubtitleEraseMode, close: closeSubtitleErase } = subtitleErase;
  const { isVideoEnhanceMode, close: closeVideoEnhance } = videoEnhance;
  const { isVideoInterpolationMode, close: closeVideoInterpolation } =
    videoInterpolation;
  const isToolMode =
    isSubtitleEraseMode || isVideoEnhanceMode || isVideoInterpolationMode;
  // 与画笔/裁剪一致：取消选中即退出擦除/增强/插帧/剪辑面板（提交中只关面板，不断后台锁）
  useEffect(() => {
    if (selected) return;
    if (isSubtitleEraseMode) closeSubtitleErase();
    if (isVideoEnhanceMode) closeVideoEnhance();
    if (isVideoInterpolationMode) closeVideoInterpolation();
    if (isVideoClipMode) closeVideoClip();
  }, [
    closeSubtitleErase,
    closeVideoClip,
    closeVideoEnhance,
    closeVideoInterpolation,
    isSubtitleEraseMode,
    isVideoClipMode,
    isVideoEnhanceMode,
    isVideoInterpolationMode,
    selected,
  ]);

  // Esc：Popover 开着时先关浮层，全部关闭后再退出工具模式；剪辑提交中不退出
  // 调色的 Esc 由 useColorLutTools 处理；不能并入这里，否则末尾分支会 preventDefault 吞掉调色弹窗的 Esc
  useEffect(() => {
    if (!isToolMode && !isVideoClipMode) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      const isTextEntry =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");
      const hasOpenOverlay = Boolean(
        document.querySelector("[data-radix-popper-content-wrapper]"),
      );
      if (isVideoClipMode) {
        if (isVideoClipSubmitting) return;
        event.preventDefault();
        event.stopPropagation();
        closeVideoClip();
        return;
      }
      if (isSubtitleEraseMode) {
        if (
          !shouldExitSubtitleEraseOnEscape({
            isMode: true,
            isSubmitting: subtitleErase.isSubmitting,
            isTextEntry,
            hasOpenOverlay,
          })
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeSubtitleErase();
        return;
      }
      if (isVideoEnhanceMode) {
        if (
          !shouldExitSubtitleEraseOnEscape({
            isMode: true,
            isSubmitting: videoEnhance.isSubmitting,
            isTextEntry,
            hasOpenOverlay,
          })
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeVideoEnhance();
        return;
      }
      if (
        !shouldExitSubtitleEraseOnEscape({
          isMode: true,
          isSubmitting: videoInterpolation.isSubmitting,
          isTextEntry,
          hasOpenOverlay,
        })
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeVideoInterpolation();
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [
    closeSubtitleErase,
    closeVideoClip,
    closeVideoEnhance,
    closeVideoInterpolation,
    isSubtitleEraseMode,
    isToolMode,
    isVideoClipMode,
    isVideoClipSubmitting,
    isVideoEnhanceMode,
    isVideoInterpolationMode,
    subtitleErase.isSubmitting,
    videoEnhance.isSubmitting,
    videoInterpolation.isSubmitting,
  ]);

  // 工具模式 / 剪辑模式禁用节点拖动，避免框选与画布拖拽冲突；退出或卸载后恢复
  const isNodeDragLocked = isToolMode || isColorLutMode || isVideoClipMode;
  useEffect(() => {
    setNodes((nds) =>
      nds.map((node) =>
        node.id === id ? { ...node, draggable: !isNodeDragLocked } : node,
      ),
    );
    return () => {
      setNodes((nds) =>
        nds.map((node) =>
          node.id === id ? { ...node, draggable: true } : node,
        ),
      );
    };
  }, [id, isNodeDragLocked, setNodes]);

  // 剪辑模式：节点内视频在 [range.start, range.end) 循环；播放头变化时 seek
  useEffect(() => {
    if (!isVideoClipMode) return;
    const video = subtitleEraseVideoRef.current;
    if (!video) return;

    const start = videoClipRange.start;
    const end = videoClipRange.end;

    const onTimeUpdate = () => {
      if (isVideoClipPlaying) {
        if (video.currentTime >= end || video.currentTime < start) {
          video.currentTime = start;
          setVideoClipPlayhead(start);
          return;
        }
      }
      setVideoClipPlayhead(video.currentTime);
    };
    const onPause = () => {
      if (!isVideoClipPlaying) return;
      void video.play().catch(() => {});
    };

    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("pause", onPause);

    if (isVideoClipPlaying) {
      const t = video.currentTime;
      if (t < start || t >= end) {
        video.currentTime = start;
        setVideoClipPlayhead(start);
      }
      void video.play().catch(() => {});
    } else {
      video.pause();
    }

    return () => {
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("pause", onPause);
    };
  }, [
    isVideoClipMode,
    isVideoClipPlaying,
    setVideoClipPlayhead,
    videoClipRange.end,
    videoClipRange.start,
    subtitleEraseVideoRef,
  ]);

  useEffect(() => {
    if (!isVideoClipMode) return;
    if (isVideoClipPlaying) return;
    const video = subtitleEraseVideoRef.current;
    if (!video) return;
    if (Math.abs(video.currentTime - videoClipPlayhead) < 1e-3) return;
    video.currentTime = videoClipPlayhead;
  }, [
    isVideoClipMode,
    isVideoClipPlaying,
    videoClipPlayhead,
    subtitleEraseVideoRef,
  ]);
}
