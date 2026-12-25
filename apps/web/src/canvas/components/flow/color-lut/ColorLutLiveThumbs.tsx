"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { getImageProxyUrl, getOssImageResizeUrl } from "@canvas/lib/api/oss";
import { DEFAULT_COLOR_GRADE_ADJUSTMENTS } from "@canvas/lib/flow/colorGrade";
import {
  COLOR_LUT_PREVIEW_MAX_LONG_EDGE,
  resolveColorLutRenderSize,
  type ColorLutMediaKind,
} from "@canvas/lib/flow/colorLut";
import type { ColorLutPreset } from "@canvas/lib/api/colorLuts";
import { lutCache } from "@canvas/lib/lut/lutCache";
import { createLutRenderer, type LutRenderer } from "@canvas/lib/lut/lutRenderer";
import {
  LUT_THUMB_HEIGHT,
  LUT_THUMB_WIDTH,
  createLutThumbStrip,
  type LutThumbStrip,
  type LutThumbTile,
} from "@canvas/lib/lut/lutThumbStrip";

const THUMB_WIDTH = LUT_THUMB_WIDTH;
const THUMB_HEIGHT = LUT_THUMB_HEIGHT;
const THUMB_MAX_EDGE = 256;
export const COLOR_LUT_NONE_THUMB_ID = "none";

const THUMB_GRADE = {
  intensity: 1,
  adjustments: DEFAULT_COLOR_GRADE_ADJUSTMENTS,
};

function paintCover(
  tile: HTMLCanvasElement,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
) {
  if (sourceWidth <= 0 || sourceHeight <= 0) return;
  if (tile.width !== THUMB_WIDTH) tile.width = THUMB_WIDTH;
  if (tile.height !== THUMB_HEIGHT) tile.height = THUMB_HEIGHT;
  const ctx = tile.getContext("2d");
  if (!ctx) return;
  const scale = Math.max(THUMB_WIDTH / sourceWidth, THUMB_HEIGHT / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  ctx.clearRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
  ctx.drawImage(source, (THUMB_WIDTH - width) / 2, (THUMB_HEIGHT - height) / 2, width, height);
}

/**
 * 用一张离屏 LUT 把当前画面画进预设条。图片画一次。
 * 视频播放时 LUT 留在显卡上，每帧用同一张卡片大小的画面把整排一起画出来。
 */
export function useColorLutLiveThumbs({
  enabled,
  presets,
  kind,
  imageUrl,
  videoRef,
  selectedPresetId,
}: {
  enabled: boolean;
  presets: readonly ColorLutPreset[];
  kind: ColorLutMediaKind;
  imageUrl?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  selectedPresetId: string | null;
}) {
  const slotsRef = useRef(new Map<string, HTMLCanvasElement>());
  const selectedRef = useRef(selectedPresetId);

  useEffect(() => {
    selectedRef.current = selectedPresetId;
  }, [selectedPresetId]);

  const register = useCallback((id: string, node: HTMLCanvasElement | null) => {
    if (node) slotsRef.current.set(id, node);
    else slotsRef.current.delete(id);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let renderer: LutRenderer | null = null;
    let strip: LutThumbStrip | null = null;
    let releaseVideo = () => {};
    let timer = 0;
    let frame = 0;
    const glCanvas = document.createElement("canvas");
    if (kind === "image") {
      try {
        renderer = createLutRenderer(glCanvas);
      } catch {
        return;
      }
    }

    const paintSource = (source: CanvasImageSource, sourceWidth: number, sourceHeight: number) => {
      const none = slotsRef.current.get(COLOR_LUT_NONE_THUMB_ID);
      if (none) paintCover(none, source, sourceWidth, sourceHeight);
    };

    const paintGraded = async (
      source: HTMLImageElement | HTMLVideoElement,
      sourceWidth: number,
      sourceHeight: number,
    ) => {
      if (!renderer || sourceWidth <= 0 || sourceHeight <= 0) return;
      paintSource(source, sourceWidth, sourceHeight);
      // 先铺当前画面，选中项最后才调色，加载期间不能留一块黑底。
      for (const preset of presets) {
        const tile = slotsRef.current.get(preset.id);
        if (tile) paintCover(tile, source, sourceWidth, sourceHeight);
      }
      const size = resolveColorLutRenderSize(sourceWidth, sourceHeight, THUMB_MAX_EDGE);
      const selectedId = selectedRef.current;
      const ordered = [...presets].sort((a, b) => {
        if (a.id === selectedId) return 1;
        if (b.id === selectedId) return -1;
        return 0;
      });
      for (const preset of ordered) {
        if (stopped) return;
        const tile = slotsRef.current.get(preset.id);
        if (!tile) continue;
        try {
          const lut = await lutCache.load(preset.id, preset.lutUrl);
          if (stopped || !renderer) return;
          renderer.setLut(lut);
          renderer.render(source, size.width, size.height, THUMB_GRADE);
          paintCover(tile, glCanvas, glCanvas.width, glCanvas.height);
        } catch {
          // 调色失败时保留上面已经铺上的当前画面。
        }
      }
    };

    if (kind === "image") {
      if (!imageUrl || !renderer) {
        renderer?.dispose();
        return;
      }
      const image = new Image();
      image.crossOrigin = "anonymous";
      const paintImage = () => {
        if (stopped) return;
        if (slotsRef.current.size === 0) {
          timer = window.setTimeout(paintImage, 50);
          return;
        }
        void paintGraded(image, image.naturalWidth, image.naturalHeight);
      };
      image.onload = () => paintImage();
      image.src = getImageProxyUrl(
        getOssImageResizeUrl(imageUrl, COLOR_LUT_PREVIEW_MAX_LONG_EDGE),
      );
    } else {
      try {
        strip = createLutThumbStrip();
      } catch {
        strip = null;
      }
      const snapshot = document.createElement("canvas");
      snapshot.width = THUMB_WIDTH;
      snapshot.height = THUMB_HEIGHT;
      const snapshotContext = snapshot.getContext("2d", { alpha: false });
      let bound: HTMLVideoElement | null = null;
      let frameHandle: number | null = null;

      const paint = (video: HTMLVideoElement) => {
        if (!snapshotContext || video.videoWidth <= 0) return;
        const scale = Math.max(THUMB_WIDTH / video.videoWidth, THUMB_HEIGHT / video.videoHeight);
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        try {
          snapshotContext.drawImage(
            video,
            (THUMB_WIDTH - width) / 2,
            (THUMB_HEIGHT - height) / 2,
            width,
            height,
          );
        } catch {
          return;
        }
        const none = slotsRef.current.get(COLOR_LUT_NONE_THUMB_ID);
        if (none) paintCover(none, snapshot, THUMB_WIDTH, THUMB_HEIGHT);
        const tiles: LutThumbTile[] = [];
        for (const preset of presets) {
          const tile = slotsRef.current.get(preset.id);
          if (!tile) continue;
          if (!strip?.hasLut(preset.id)) paintCover(tile, snapshot, THUMB_WIDTH, THUMB_HEIGHT);
          else tiles.push({ id: preset.id, tile });
        }
        strip?.render(snapshot, tiles);
      };

      for (const preset of presets) {
        void lutCache.load(preset.id, preset.lutUrl).then((lut) => {
          if (stopped) return;
          strip?.setLut(preset.id, lut);
          const video = videoRef?.current;
          if (video && video.readyState >= 2) paint(video);
        });
      }

      const onStill = () => {
        if (bound && bound.readyState >= 2) paint(bound);
      };
      const onVideoFrame = () => {
        if (stopped || !bound) return;
        if (!bound.paused && !bound.ended && bound.readyState >= 2) paint(bound);
        frameHandle = bound.requestVideoFrameCallback(onVideoFrame);
      };
      const unbind = () => {
        if (!bound) return;
        if (frameHandle !== null) bound.cancelVideoFrameCallback(frameHandle);
        frameHandle = null;
        bound.removeEventListener("loadeddata", onStill);
        bound.removeEventListener("seeked", onStill);
        bound.removeEventListener("pause", onStill);
        bound = null;
      };
      releaseVideo = unbind;
      const bind = (video: HTMLVideoElement) => {
        bound = video;
        video.addEventListener("loadeddata", onStill);
        video.addEventListener("seeked", onStill);
        video.addEventListener("pause", onStill);
        if (typeof video.requestVideoFrameCallback === "function") {
          frameHandle = video.requestVideoFrameCallback(onVideoFrame);
        }
        if (video.readyState >= 2) paint(video);
      };
      const watch = () => {
        if (stopped) return;
        const current = videoRef?.current ?? null;
        if (current !== bound) {
          unbind();
          if (current) bind(current);
        } else if (
          bound &&
          !bound.paused &&
          !bound.ended &&
          typeof bound.requestVideoFrameCallback !== "function"
        ) {
          if (bound.readyState >= 2) paint(bound);
        }
        frame = window.requestAnimationFrame(watch);
      };
      frame = window.requestAnimationFrame(watch);
    }

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      releaseVideo();
      renderer?.dispose();
      strip?.dispose();
    };
  }, [enabled, imageUrl, kind, presets, videoRef]);

  return register;
}
