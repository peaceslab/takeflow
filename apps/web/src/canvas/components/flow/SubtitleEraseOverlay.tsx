"use client";

import { useTranslations } from "next-intl";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "@xyflow/react";
import {
  displayRectToNormalizedRect,
  getContainedMediaRect,
  isSubtitleEraseRectLargeEnough,
  normalizedRectToDisplayRect,
  replaceSubtitleEraseRect,
  applySubtitleEraseDragFromPointer,
  MAX_SUBTITLE_ERASE_REGIONS,
  type DisplayRect,
  type NormalizedSubtitleEraseRect,
  type SubtitleEraseDragHandle,
} from "@canvas/lib/flow/subtitleErase";

type DragHandle = SubtitleEraseDragHandle;

interface SubtitleEraseOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  regions: NormalizedSubtitleEraseRect[];
  selectedRegionIndex: number | null;
  disabled: boolean;
  onRegionsChange: (regions: NormalizedSubtitleEraseRect[]) => void;
  onSelectedRegionIndexChange: (index: number | null) => void;
}

interface DragState {
  handle: DragHandle;
  index: number;
  rect: DisplayRect;
}

const HANDLE_CURSOR: Record<Exclude<DragHandle, "move" | "create">, string> = {
  n: "cursor-ns-resize",
  s: "cursor-ns-resize",
  e: "cursor-ew-resize",
  w: "cursor-ew-resize",
  ne: "cursor-nesw-resize",
  nw: "cursor-nwse-resize",
  se: "cursor-nwse-resize",
  sw: "cursor-nesw-resize",
};

const RESIZE_HANDLES: Array<Exclude<DragHandle, "move" | "create">> = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];

/** 输入控件聚焦时不劫持 Delete/Backspace */
function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * 视频内容区上的字幕擦除框选层。
 * 只在 `object-contain` 后的真实画面内响应指针，黑边不产生区域。
 */
export function SubtitleEraseOverlay({
  videoRef,
  containerRef,
  regions,
  selectedRegionIndex,
  disabled,
  onRegionsChange,
  onSelectedRegionIndexChange,
}: SubtitleEraseOverlayProps) {
  const t = useTranslations("flow");
  const [mediaRect, setMediaRect] = useState<DisplayRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });
  const [drag, setDrag] = useState<DragState | null>(null);
  const viewportZoom = useStore((s) => s.transform[2] || 1);

  const pointerRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startRect: DisplayRect;
    handle: DragHandle;
    index: number;
  } | null>(null);
  // 窗口级监听只绑定一次，运行期数据统一走 ref 读取
  const liveRef = useRef({ regions, mediaRect, zoom: 1, drag, onRegionsChange });

  useLayoutEffect(() => {
    liveRef.current = {
      regions,
      mediaRect,
      zoom: viewportZoom > 0 ? viewportZoom : 1,
      drag,
      onRegionsChange,
    };
  }, [drag, mediaRect, onRegionsChange, regions, viewportZoom]);

  // 容器或视频固有尺寸变化时重算内容区，保证缩放、平移和节点 resize 后区域仍贴合画面
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let video: HTMLVideoElement | null = null;
    let poll = 0;

    const measure = () => {
      const current = videoRef.current;
      const next = getContainedMediaRect(
        { width: container.clientWidth, height: container.clientHeight },
        { width: current?.videoWidth ?? 0, height: current?.videoHeight ?? 0 },
      );
      setMediaRect((prev) =>
        prev.x === next.x &&
        prev.y === next.y &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
    };

    const attachVideo = () => {
      const next = videoRef.current;
      if (next !== video) {
        video?.removeEventListener("loadedmetadata", measure);
        video?.removeEventListener("loadeddata", measure);
        video = next;
        video?.addEventListener("loadedmetadata", measure);
        video?.addEventListener("loadeddata", measure);
      }
      measure();
      if (poll && (videoRef.current?.videoWidth ?? 0) > 0) {
        window.clearInterval(poll);
        poll = 0;
      }
    };

    const observer = new ResizeObserver(attachVideo);
    observer.observe(container);
    poll = window.setInterval(attachVideo, 250);
    attachVideo();

    return () => {
      observer.disconnect();
      window.clearInterval(poll);
      video?.removeEventListener("loadedmetadata", measure);
      video?.removeEventListener("loadeddata", measure);
    };
  }, [containerRef, videoRef]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pointer = pointerRef.current;
      if (!pointer || pointer.pointerId !== event.pointerId) return;
      event.preventDefault();

      const nextRect = applySubtitleEraseDragFromPointer(
        pointer.startRect,
        pointer.handle,
        event.clientX - pointer.startX,
        event.clientY - pointer.startY,
        liveRef.current.zoom,
      );
      setDrag({
        handle: pointer.handle,
        index: pointer.index,
        rect: nextRect,
      });
    };

    const onUp = (event: PointerEvent) => {
      const pointer = pointerRef.current;
      const current = liveRef.current.drag;
      if (!pointer || pointer.pointerId !== event.pointerId) return;

      pointerRef.current = null;
      setDrag(null);
      if (!current) return;

      const {
        regions: currentRegions,
        mediaRect: rect,
        onRegionsChange: commit,
      } = liveRef.current;
      const normalized = displayRectToNormalizedRect(current.rect, rect);

      // 误触级别的小框不落库：新建时丢弃，编辑时保留原值
      if (!isSubtitleEraseRectLargeEnough(normalized)) {
        if (current.handle === "create") onSelectedRegionIndexChange(null);
        return;
      }

      const next = replaceSubtitleEraseRect(currentRegions, current.index, normalized);
      if (next !== currentRegions) {
        commit(next);
        onSelectedRegionIndexChange(current.index);
      }
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [onSelectedRegionIndexChange]);

  useEffect(() => {
    if (disabled || selectedRegionIndex == null) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (isTextEntryTarget(event.target)) return;

      event.preventDefault();
      event.stopPropagation();
      onRegionsChange(regions.filter((_, index) => index !== selectedRegionIndex));
      onSelectedRegionIndexChange(null);
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [disabled, onRegionsChange, onSelectedRegionIndexChange, regions, selectedRegionIndex]);

  const beginDrag = useCallback(
    (handle: DragHandle, index: number, rect: DisplayRect) =>
      (event: React.PointerEvent<HTMLDivElement>) => {
        if (disabled || event.button !== 0) return;
        // 阻止冒泡：框选不应触发 React Flow 的节点拖动与选区
        event.stopPropagation();
        event.preventDefault();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 部分环境下 pointer 已释放；窗口级 move/up 仍能收尾
        }
        pointerRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startRect: rect,
          handle,
          index,
        };
        setDrag({ handle, index, rect });
        if (handle !== "create") onSelectedRegionIndexChange(index);
      },
    [disabled, onSelectedRegionIndexChange],
  );

  const handleBackdropPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (disabled || event.button !== 0) return;
      if (regions.length >= MAX_SUBTITLE_ERASE_REGIONS) {
        event.stopPropagation();
        return;
      }

      const bounds = event.currentTarget.getBoundingClientRect();
      const zoom = viewportZoom > 0 ? viewportZoom : 1;
      const origin = {
        x: (event.clientX - bounds.left) / zoom + mediaRect.x,
        y: (event.clientY - bounds.top) / zoom + mediaRect.y,
        width: 0,
        height: 0,
      };

      onSelectedRegionIndexChange(null);
      beginDrag("create", regions.length, origin)(event);
    },
    [
      beginDrag,
      disabled,
      mediaRect.x,
      mediaRect.y,
      onSelectedRegionIndexChange,
      regions.length,
      viewportZoom,
    ],
  );

  if (mediaRect.width <= 0 || mediaRect.height <= 0) return null;

  const toLocal = (rect: DisplayRect): DisplayRect => ({
    ...rect,
    x: rect.x - mediaRect.x,
    y: rect.y - mediaRect.y,
  });

  const editingIndex = drag && drag.handle !== "create" ? drag.index : null;
  const creatingRect = drag && drag.handle === "create" ? toLocal(drag.rect) : null;

  return (
    <div
      className="nodrag nopan pointer-events-auto absolute z-30"
      style={{
        left: mediaRect.x,
        top: mediaRect.y,
        width: mediaRect.width,
        height: mediaRect.height,
        touchAction: "none",
      }}
    >
      {/*
        扩图锁会让 RF 节点 wrapper 设 pointer-events:none（不可选且不可拖）。
        子层必须显式 pointer-events-auto，否则框选/拖框全部失效。
      */}
      <div
        className={`pointer-events-auto absolute inset-0 ${disabled ? "cursor-default" : "cursor-crosshair"}`}
        onPointerDown={handleBackdropPointerDown}
      />

      {regions.map((region, index) => {
        const containerRect =
          editingIndex === index && drag
            ? drag.rect
            : normalizedRectToDisplayRect(region, mediaRect);
        const rect = toLocal(containerRect);
        const isSelected = selectedRegionIndex === index;

        return (
          <div
            key={`region-${index}`}
            className={`pointer-events-auto absolute border-2 ${
              isSelected ? "border-primary bg-primary/20" : "border-white/70 bg-white/10"
            } ${disabled ? "cursor-default" : "cursor-move"}`}
            style={{
              left: rect.x,
              top: rect.y,
              width: rect.width,
              height: rect.height,
            }}
            onPointerDown={beginDrag("move", index, containerRect)}
          >
            <span className="absolute -top-6 left-0 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
              {t("region", { index: index + 1 })}
            </span>

            {!disabled && isSelected
              ? RESIZE_HANDLES.map((handle) => (
                  <div
                    key={handle}
                    role="button"
                    tabIndex={-1}
                    aria-label={t("eraseHandle", { index: index + 1, handle })}
                    className={`pointer-events-auto absolute size-2 border border-white bg-primary ${HANDLE_CURSOR[handle]}`}
                    style={{
                      left: handle.includes("w")
                        ? -4
                        : handle.includes("e")
                          ? rect.width - 4
                          : rect.width / 2 - 4,
                      top: handle.includes("n")
                        ? -4
                        : handle.includes("s")
                          ? rect.height - 4
                          : rect.height / 2 - 4,
                    }}
                    onPointerDown={beginDrag(handle, index, containerRect)}
                  />
                ))
              : null}
          </div>
        );
      })}

      {creatingRect ? (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-primary bg-primary/10"
          style={{
            left: creatingRect.x,
            top: creatingRect.y,
            width: creatingRect.width,
            height: creatingRect.height,
          }}
        />
      ) : null}
    </div>
  );
}
