"use client";

import { useTranslations } from "next-intl";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "@xyflow/react";
import {
  clampExpandFrameKeepingAspect,
  type ExpandAspectPreset,
  type ExpandFrameRect,
} from "@canvas/lib/flow/composeExpandCanvas";

type ResizeHandle =
  | "n"
  | "s"
  | "e"
  | "w"
  | "ne"
  | "nw"
  | "se"
  | "sw"
  | "move";

interface ExpandFrameProps {
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  /** 原图在节点内的显示宽高（object-contain 后） */
  displayWidth: number;
  displayHeight: number;
  /**
   * 原图显示区域相对「节点根」的偏移（用于把扩图画布置于节点外、仍与原图对齐）
   */
  imageOffset: { left: number; top: number };
  frame: ExpandFrameRect;
  aspect: ExpandAspectPreset;
  onFrameChange: (frame: ExpandFrameRect) => void;
}

function parseAspectRatio(
  aspect: ExpandAspectPreset,
  imageWidth: number,
  imageHeight: number,
): number {
  if (aspect === "original") {
    return imageWidth / Math.max(1, imageHeight);
  }
  const [w, h] = aspect.split(":").map(Number);
  if (!w || !h) return imageWidth / Math.max(1, imageHeight);
  return w / h;
}

function applyResize(
  start: ExpandFrameRect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  lockedRatio: number,
): ExpandFrameRect {
  let { x, y, width, height } = start;

  if (handle === "move") {
    return { x: x + dx, y: y + dy, width, height };
  }

  const fromN = handle.includes("n");
  const fromS = handle.includes("s");
  const fromE = handle.includes("e");
  const fromW = handle.includes("w");

  if (fromE) width += dx;
  if (fromW) {
    x += dx;
    width -= dx;
  }
  if (fromS) height += dy;
  if (fromN) {
    y += dy;
    height -= dy;
  }

  const isCorner = (fromN || fromS) && (fromE || fromW);
  const isHorizontalEdge = handle === "e" || handle === "w";
  const isVerticalEdge = handle === "n" || handle === "s";

  if (isCorner || isHorizontalEdge) {
    const nextWidth = Math.max(1, width);
    const nextHeight = nextWidth / lockedRatio;
    if (fromN && !fromS) {
      y = start.y + start.height - nextHeight;
    } else if (fromS && !fromN) {
      y = start.y;
    } else {
      y = start.y + (start.height - nextHeight) / 2;
    }
    if (fromW && !fromE) {
      x = start.x + start.width - nextWidth;
    }
    width = nextWidth;
    height = nextHeight;
  } else if (isVerticalEdge) {
    const nextHeight = Math.max(1, height);
    const nextWidth = nextHeight * lockedRatio;
    x = start.x + (start.width - nextWidth) / 2;
    if (fromN && !fromS) {
      y = start.y + start.height - nextHeight;
    } else {
      y = start.y;
    }
    width = nextWidth;
    height = nextHeight;
  }

  return { x, y, width, height };
}

const HANDLE_CURSOR: Record<Exclude<ResizeHandle, "move">, string> = {
  n: "cursor-ns-resize",
  s: "cursor-ns-resize",
  e: "cursor-ew-resize",
  w: "cursor-ew-resize",
  ne: "cursor-nesw-resize",
  nw: "cursor-nwse-resize",
  se: "cursor-nwse-resize",
  sw: "cursor-nesw-resize",
};

/** 三分线位置：1/3、2/3 */
const THIRD_LINE_POSITIONS = ["33.333%", "66.667%"] as const;

/**
 * 扩图画布外框：挂在节点根上（节点外、不被 Card overflow 裁切）。
 * 黑底目标画布 + 原图嵌在框内相对位置，边中/四角手柄拖拽外扩。
 * 对齐竞品：扩图时可见的是「大于原图」的黑色目标画幅，而非贴在图上的裁剪框。
 */
export function ExpandFrame({
  imageUrl,
  imageWidth,
  imageHeight,
  displayWidth,
  displayHeight,
  imageOffset,
  frame,
  aspect,
  onFrameChange,
}: ExpandFrameProps) {
  const t = useTranslations("flow");
  const dragRef = useRef<{
    handle: ResizeHandle;
    pointerId: number;
    startX: number;
    startY: number;
    startFrame: ExpandFrameRect;
  } | null>(null);
  const scaleRef = useRef({ scaleX: 1, scaleY: 1, lockedRatio: 1, zoom: 1 });
  const commitFrameRef = useRef<(next: ExpandFrameRect) => void>(() => {});
  /** 对齐竞品：拖拽外框时显示三分参考网格 */
  const [isDragging, setIsDragging] = useState(false);
  const viewportZoom = useStore((s) => s.transform[2] || 1);

  const scaleX = displayWidth / Math.max(1, imageWidth);
  const scaleY = displayHeight / Math.max(1, imageHeight);
  const lockedRatio = parseAspectRatio(aspect, imageWidth, imageHeight);

  const frameDisplayW = frame.width * scaleX;
  const frameDisplayH = frame.height * scaleY;
  const canvasLeft = imageOffset.left + frame.x * scaleX;
  const canvasTop = imageOffset.top + frame.y * scaleY;
  const imageInCanvasLeft = -frame.x * scaleX;
  const imageInCanvasTop = -frame.y * scaleY;

  const commitFrame = useCallback(
    (next: ExpandFrameRect) => {
      onFrameChange(
        clampExpandFrameKeepingAspect(
          next,
          imageWidth,
          imageHeight,
          lockedRatio,
        ),
      );
    },
    [imageHeight, imageWidth, lockedRatio, onFrameChange],
  );

  // 指针监听读 ref；layout 阶段同步，避免 render 期写 ref，且拖拽前已更新
  useLayoutEffect(() => {
    scaleRef.current = {
      scaleX,
      scaleY,
      lockedRatio,
      zoom: viewportZoom > 0 ? viewportZoom : 1,
    };
    commitFrameRef.current = commitFrame;
  }, [commitFrame, lockedRatio, scaleX, scaleY, viewportZoom]);

  const endDrag = useCallback((pointerId?: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (pointerId != null && drag.pointerId !== pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
  }, []);

  // 窗口级监听：避免外框随拖拽重绘后丢失 pointer capture，导致网格闪一下就没
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      e.preventDefault();
      const { scaleX: sx, scaleY: sy, lockedRatio: ratio, zoom } =
        scaleRef.current;
      const z = zoom > 0 ? zoom : 1;
      // client 像素 → 节点本地 → 原图像素（需除 viewport zoom）
      const dx = (e.clientX - drag.startX) / (sx * z);
      const dy = (e.clientY - drag.startY) / (sy * z);
      commitFrameRef.current(
        applyResize(drag.startFrame, drag.handle, dx, dy, ratio),
      );
    };

    const onUp = (e: PointerEvent) => {
      endDrag(e.pointerId);
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [endDrag]);

  const handlePointerDown = useCallback(
    (handle: ResizeHandle) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      dragRef.current = {
        handle,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startFrame: { ...frame },
      };
      setIsDragging(true);
    },
    [frame],
  );

  // 对齐竞品：细框线 + 紧贴线外侧的等粗 L/短杠（角边同粗，不留黑缝）
  const BORDER_W = 1;
  const HANDLE_SW = 2; // 角与边同一粗细（接近竞品视觉）
  const HANDLE_ARM = 12;
  const HANDLE_GAP = 0; // 紧贴线外缘
  const svgPad = HANDLE_SW;

  return (
    <div
      className="pointer-events-none absolute left-0 top-0 z-50 overflow-visible"
      style={{ width: 0, height: 0 }}
    >
      <div
        className="absolute overflow-visible"
        style={{
          left: canvasLeft,
          top: canvasTop,
          width: frameDisplayW,
          height: frameDisplayH,
        }}
      >
        {/* 毛玻璃垫底（仅预览）；提交合成仍用纯黑底，与固定 prompt 一致 */}
        <div
          className="absolute inset-0 overflow-hidden bg-black/50 backdrop-blur-md pointer-events-auto nodrag nopan cursor-move"
          style={{ touchAction: "none" }}
          onPointerDown={handlePointerDown("move")}
        >
          {/* 扩图合成预览：动态 OSS URL，不适用 next/image */}
          <img
            src={imageUrl}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none select-none"
            style={{
              left: imageInCanvasLeft,
              top: imageInCanvasTop,
              width: displayWidth,
              height: displayHeight,
            }}
          />

          {isDragging ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{ zIndex: 2 }}
            >
              {THIRD_LINE_POSITIONS.map((pos) => (
                <span
                  key={`v-${pos}`}
                  className="absolute top-0 h-full"
                  style={{
                    left: pos,
                    width: 1,
                    marginLeft: -0.5,
                    backgroundColor: "rgba(255, 255, 255, 0.65)",
                  }}
                />
              ))}
              {THIRD_LINE_POSITIONS.map((pos) => (
                <span
                  key={`h-${pos}`}
                  className="absolute left-0 w-full"
                  style={{
                    top: pos,
                    height: 1,
                    marginTop: -0.5,
                    backgroundColor: "rgba(255, 255, 255, 0.65)",
                  }}
                />
              ))}
            </div>
          ) : null}
        </div>

        {/* 细框线 + 线外手柄（SVG 保证角/边同粗细、缝隙均匀） */}
        <svg
          aria-hidden
          className="pointer-events-none absolute"
          width={frameDisplayW + svgPad * 2}
          height={frameDisplayH + svgPad * 2}
          style={{ left: -svgPad, top: -svgPad, overflow: "visible" }}
          shapeRendering="crispEdges"
        >
          {/* 细白框 */}
          <rect
            x={svgPad + BORDER_W / 2}
            y={svgPad + BORDER_W / 2}
            width={Math.max(0, frameDisplayW - BORDER_W)}
            height={Math.max(0, frameDisplayH - BORDER_W)}
            fill="none"
            stroke="#fff"
            strokeWidth={BORDER_W}
          />

          {/* 四角 L：实心矩形拼成，线宽 = HANDLE_SW */}
          {(
            [
              // nw
              {
                hx: svgPad - HANDLE_GAP - HANDLE_SW,
                hy: svgPad - HANDLE_GAP - HANDLE_SW,
                vx: svgPad - HANDLE_GAP - HANDLE_SW,
                vy: svgPad - HANDLE_GAP - HANDLE_SW,
              },
              // ne
              {
                hx: svgPad + frameDisplayW + HANDLE_GAP + HANDLE_SW - HANDLE_ARM,
                hy: svgPad - HANDLE_GAP - HANDLE_SW,
                vx: svgPad + frameDisplayW + HANDLE_GAP,
                vy: svgPad - HANDLE_GAP - HANDLE_SW,
              },
              // sw
              {
                hx: svgPad - HANDLE_GAP - HANDLE_SW,
                hy: svgPad + frameDisplayH + HANDLE_GAP,
                vx: svgPad - HANDLE_GAP - HANDLE_SW,
                vy: svgPad + frameDisplayH + HANDLE_GAP + HANDLE_SW - HANDLE_ARM,
              },
              // se
              {
                hx: svgPad + frameDisplayW + HANDLE_GAP + HANDLE_SW - HANDLE_ARM,
                hy: svgPad + frameDisplayH + HANDLE_GAP,
                vx: svgPad + frameDisplayW + HANDLE_GAP,
                vy: svgPad + frameDisplayH + HANDLE_GAP + HANDLE_SW - HANDLE_ARM,
              },
            ] as const
          ).map((p, i) => (
            <g key={`corner-${i}`}>
              <rect
                x={p.hx}
                y={p.hy}
                width={HANDLE_ARM}
                height={HANDLE_SW}
                fill="#fff"
              />
              <rect
                x={p.vx}
                y={p.vy}
                width={HANDLE_SW}
                height={HANDLE_ARM}
                fill="#fff"
              />
            </g>
          ))}

          {/* 四边中点短杠：与角标同粗细 */}
          <rect
            x={svgPad + frameDisplayW / 2 - HANDLE_ARM / 2}
            y={svgPad - HANDLE_GAP - HANDLE_SW}
            width={HANDLE_ARM}
            height={HANDLE_SW}
            fill="#fff"
          />
          <rect
            x={svgPad + frameDisplayW / 2 - HANDLE_ARM / 2}
            y={svgPad + frameDisplayH + HANDLE_GAP}
            width={HANDLE_ARM}
            height={HANDLE_SW}
            fill="#fff"
          />
          <rect
            x={svgPad - HANDLE_GAP - HANDLE_SW}
            y={svgPad + frameDisplayH / 2 - HANDLE_ARM / 2}
            width={HANDLE_SW}
            height={HANDLE_ARM}
            fill="#fff"
          />
          <rect
            x={svgPad + frameDisplayW + HANDLE_GAP}
            y={svgPad + frameDisplayH / 2 - HANDLE_ARM / 2}
            width={HANDLE_SW}
            height={HANDLE_ARM}
            fill="#fff"
          />
        </svg>

        {/* 热区手柄 */}
        {(
          [
            ["nw", { left: -svgPad, top: -svgPad }],
            ["ne", { right: -svgPad, top: -svgPad }],
            ["sw", { left: -svgPad, bottom: -svgPad }],
            ["se", { right: -svgPad, bottom: -svgPad }],
            [
              "n",
              { left: "50%", top: -svgPad, transform: "translateX(-50%)" },
            ],
            [
              "s",
              {
                left: "50%",
                bottom: -svgPad,
                transform: "translateX(-50%)",
              },
            ],
            [
              "w",
              { top: "50%", left: -svgPad, transform: "translateY(-50%)" },
            ],
            [
              "e",
              { top: "50%", right: -svgPad, transform: "translateY(-50%)" },
            ],
          ] as const
        ).map(([handle, pos]) => (
          <div
            key={handle}
            role="button"
            tabIndex={-1}
            aria-label={t("expandHandle", { handle })}
            className={`absolute z-10 size-4 nodrag nopan pointer-events-auto ${HANDLE_CURSOR[handle]}`}
            style={{ touchAction: "none", ...pos }}
            onPointerDown={handlePointerDown(handle)}
          />
        ))}
      </div>
    </div>
  );
}
