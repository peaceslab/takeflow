"use client";

import { useTranslations } from "next-intl";

import {
  useRef,
  useState,
  useCallback,
  useImperativeHandle,
  forwardRef,
  useEffect,
  useLayoutEffect,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import fabric from "fabric";
import { getImageProxyUrl } from "@canvas/lib/api/oss";

// ==================== 类型定义 ====================
export type DrawingTool = "select" | "pen" | "eraser" | "rectangle" | "circle" | "arrow" | "text";

export interface DrawingElement {
  id: string;
  type: DrawingTool;
  data: {
    points?: number[];
    stroke?: string;
    strokeWidth?: number;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    startX?: number;
    startY?: number;
    endX?: number;
    endY?: number;
    text?: string;
    fontSize?: number;
    fontFamily?: string;
  };
}

interface NodeDrawingCanvasProps {
  width?: number;  // 改为可选，如果不传则使用容器尺寸
  height?: number; // 改为可选，如果不传则使用容器尺寸
  enabled: boolean;
  tool: DrawingTool;
  strokeWidth?: number;
  strokeColor?: string;
  backgroundImageUrl?: string;
  onToolChange?: (tool: DrawingTool) => void;
  /** 底图就绪状态：加载中为 false；Fabric 挂上背景成功为 true；失败时为 true（保存可走「底图+笔迹」合成导出） */
  onBackgroundReadyChange?: (ready: boolean) => void;
  /** 底图已经画进 Fabric。失败时为 false，调用方应继续显示原缩略图 */
  onBackgroundPaintedChange?: (painted: boolean) => void;
  /**
   * 为 false 时不把底图画进画布，笔迹叠在节点原图上。
   * 分镜标注没有底下的图片层，保持默认 true。
   */
  paintBackground?: boolean;
  /** cover 铺满节点，和节点里看到的图一致；contain 完整显示全图（分镜标注使用） */
  backgroundFit?: "cover" | "contain";
  /** 撤销栈变化：canUndo 表示除初始空快照外还有笔迹 */
  onHistoryChange?: (history: { canUndo: boolean; canRedo: boolean }) => void;
  /** 审核标注专用：快速拖到边缘时持续捕获指针，不影响现有画布默认行为 */
  capturePointer?: boolean;
}

export interface NodeDrawingCanvasRef {
  clear: () => void;
  undo: () => void;
  redo: () => void;
  hasDrawings: () => boolean;
  exportToImage: () => Promise<Blob | null>;
}

type DrawingInputEvent =
  | ReactMouseEvent<HTMLDivElement>
  | ReactPointerEvent<HTMLDivElement>;

// ==================== 常量定义 ====================
const DEFAULT_FONT_SIZE = 20;
const DEFAULT_FONT_FAMILY = "Arial";

/** 笔宽 2 对应字号 20，更粗的笔写出更大的字 */
function fontSizeFromStroke(strokeWidth: number) {
  return Math.max(12, strokeWidth * (DEFAULT_FONT_SIZE / 2));
}
const EXPORT_MULTIPLIER = 2;
const SELECTION_CHECK_DELAY = 50;

// ==================== 工具函数（组件外部） ====================

/**
 * 获取 Fabric.js 类构造函数（兼容 5.3.1 版本）
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getFabricClass(className: string): new (...args: any[]) => any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fabricObj = fabric as any;
  return fabricObj.fabric?.[className] || fabricObj[className];
}

/**
 * 将点数组转换为 SVG 路径字符串
 */
function pointsToSVGPath(points: number[]): string {
  if (points.length < 4) return "";
  let path = `M ${points[0]} ${points[1]}`;
  for (let i = 2; i < points.length; i += 2) {
    path += ` L ${points[i]} ${points[i + 1]}`;
  }
  return path;
}

/** 箭头头部随笔宽变大，细线也保持能看清的最小箭头 */
function arrowHeadLength(strokeWidth: number) {
  return Math.max(12, strokeWidth * 4);
}

/**
 * 创建箭头路径字符串
 */
function createArrowPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  headLength: number,
): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const arrowX1 = x2 - headLength * Math.cos(angle - Math.PI / 6);
  const arrowY1 = y2 - headLength * Math.sin(angle - Math.PI / 6);
  const arrowX2 = x2 - headLength * Math.cos(angle + Math.PI / 6);
  const arrowY2 = y2 - headLength * Math.sin(angle + Math.PI / 6);

  return `M ${x1} ${y1} L ${x2} ${y2} M ${arrowX1} ${arrowY1} L ${x2} ${y2} L ${arrowX2} ${arrowY2}`;
}

/**
 * 检查对象是否为文本对象
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isTextObject(obj: any): boolean {
  return obj && (obj.type === 'i-text' || obj.type === 'text' || obj.type === 'textbox');
}

/** 把当前颜色和笔宽写到一个已选中的标注上。图片（擦除后的栅格）不改。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyMarkStyle(obj: any, color: string, width: number): boolean {
  if (!obj || obj.isEraserPreview || obj.type === "image") return false;
  if (obj.type === "activeSelection") {
    let changed = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    obj.forEachObject?.((child: any) => {
      if (applyMarkStyle(child, color, width)) changed = true;
    });
    if (changed) obj.setCoords?.();
    return changed;
  }
  if (isTextObject(obj)) {
    const fontSize = fontSizeFromStroke(width);
    if (obj.fill === color && obj.fontSize === fontSize) return false;
    obj.set({ fill: color, fontSize });
    obj.setCoords?.();
    return true;
  }
  const fill = obj.fill;
  const recolorFill = typeof fill === "string" && fill !== "" && fill !== "transparent";
  if (obj.stroke === color && obj.strokeWidth === width && (!recolorFill || fill === color)) {
    return false;
  }
  const next: Record<string, unknown> = { stroke: color, strokeWidth: width };
  if (recolorFill) next.fill = color;
  obj.set(next);
  obj.setCoords?.();
  return true;
}

/**
 * 底图是否已具备可栅格化的像素（仅 backgroundImage 存在不够，坏图/代理 404 仍可能为“空”）
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isBackgroundObjectRenderable(bg: any): boolean {
  if (!bg) return false;
  const el = bg.getElement?.() ?? bg._element;
  if (el && 'naturalWidth' in el) {
    const imgEl = el as HTMLImageElement;
    return imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0;
  }
  const w = typeof bg.width === 'number' ? bg.width : 0;
  const h = typeof bg.height === 'number' ? bg.height : 0;
  return w > 0 && h > 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isFabricBackgroundRenderable(canvas: any): boolean {
  if (!canvas) return false;
  return isBackgroundObjectRenderable(canvas.backgroundImage);
}

type BackgroundFit = "cover" | "contain";

type FabricImageLike = {
  getElement?: () => HTMLImageElement | HTMLCanvasElement | null;
  _element?: HTMLImageElement | HTMLCanvasElement | null;
  width?: number;
  height?: number;
  set: (props: Record<string, unknown>) => void;
};

/**
 * 将背景图按 cover/contain 适配画布
 */
function applyBackgroundFit(
  img: FabricImageLike,
  canvasWidth: number,
  canvasHeight: number,
  fit: BackgroundFit,
): boolean {
  const el = img.getElement?.() ?? img._element;
  let nw = img.width ?? 0;
  let nh = img.height ?? 0;
  if (el && 'naturalWidth' in el) {
    const imgEl = el as HTMLImageElement;
    nw = imgEl.naturalWidth || nw;
    nh = imgEl.naturalHeight || nh;
  } else if (el) {
    nw = el.width || nw;
    nh = el.height || nh;
  }
  if (nw <= 0 || nh <= 0) return false;
  const scale =
    fit === "contain"
      ? Math.min(canvasWidth / nw, canvasHeight / nh)
      : Math.max(canvasWidth / nw, canvasHeight / nh);
  const scaledW = nw * scale;
  const scaledH = nh * scale;
  img.set({
    scaleX: scale,
    scaleY: scale,
    left: (canvasWidth - scaledW) / 2,
    top: (canvasHeight - scaledH) / 2,
    originX: "left",
    originY: "top",
    selectable: false,
    evented: false,
  });
  return true;
}

/** 同源 / 代理 URL 加载为 Image，供导出合成（不依赖 Fabric.backgroundImage） */
function loadImageElementForExport(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** 2D：按 fit 适配目标矩形（逻辑坐标） */
function drawBackgroundFit2d(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cw: number,
  ch: number,
  fit: BackgroundFit,
): boolean {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (nw <= 0 || nh <= 0) return false;
  const scale =
    fit === "contain" ? Math.min(cw / nw, ch / nh) : Math.max(cw / nw, ch / nh);
  const dw = nw * scale;
  const dh = nh * scale;
  const dx = (cw - dw) / 2;
  const dy = (ch - dh) / 2;
  ctx.drawImage(img, 0, 0, nw, nh, dx, dy, dw, dh);
  return true;
}

/**
 * Fabric 底图未挂上时：自行绘制底图 + Fabric 下层画布笔迹，保证导出含底图与线。
 */
async function exportCompositeCanvas(
  fabricCanvas: InstanceType<typeof fabric.Canvas>,
  originalBackgroundUrl: string,
  fit: BackgroundFit = "cover",
): Promise<Blob | null> {
  const proxyUrl = getImageProxyUrl(originalBackgroundUrl);
  const bgImg = await loadImageElementForExport(proxyUrl);
  if (!bgImg) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lower = (fabricCanvas as any).lowerCanvasEl as HTMLCanvasElement | undefined;
  if (!lower || !(lower instanceof HTMLCanvasElement)) return null;

  const m = EXPORT_MULTIPLIER;
  // fabric 运行时有 getWidth/getHeight，@types/fabric 的 Canvas 类型未声明，需兼容读取
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fc = fabricCanvas as any;
  const w = (typeof fc.getWidth === 'function' ? fc.getWidth() : fc.width) as number;
  const h = (typeof fc.getHeight === 'function' ? fc.getHeight() : fc.height) as number;
  if (!w || !h) return null;
  const out = document.createElement('canvas');
  out.width = Math.round(w * m);
  out.height = Math.round(h * m);
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.scale(m, m);
  if (!drawBackgroundFit2d(ctx, bgImg, w, h, fit)) return null;
  ctx.drawImage(lower, 0, 0, lower.width, lower.height, 0, 0, w, h);

  try {
    const dataUrl = out.toDataURL('image/png', 1);
    const response = await fetch(dataUrl);
    return await response.blob();
  } catch {
    return null;
  }
}

function canvasLogicalSize(fabricCanvas: {
  getWidth?: () => number;
  getHeight?: () => number;
  width?: number;
  height?: number;
}) {
  const cw = (typeof fabricCanvas.getWidth === "function"
    ? fabricCanvas.getWidth()
    : fabricCanvas.width) as number;
  const ch = (typeof fabricCanvas.getHeight === "function"
    ? fabricCanvas.getHeight()
    : fabricCanvas.height) as number;
  return { cw, ch };
}

function elementPixelSize(el: HTMLImageElement | HTMLCanvasElement) {
  if ("naturalWidth" in el && el.naturalWidth > 0 && el.naturalHeight > 0) {
    return { width: el.naturalWidth, height: el.naturalHeight };
  }
  if (el.width > 0 && el.height > 0) {
    return { width: el.width, height: el.height };
  }
  return null;
}

/** 底图在编辑画布上的缩放与偏移，与 applyBackgroundFit 一致 */
function backgroundPlacement(
  nw: number,
  nh: number,
  cw: number,
  ch: number,
  fit: BackgroundFit,
) {
  const scale =
    fit === "contain" ? Math.min(cw / nw, ch / nh) : Math.max(cw / nw, ch / nh);
  const dw = nw * scale;
  const dh = nh * scale;
  return {
    scale,
    dx: (cw - dw) / 2,
    dy: (ch - dh) / 2,
  };
}

function readRenderableElement(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bg: any,
): HTMLImageElement | HTMLCanvasElement | null {
  const el = (bg?.getElement?.() ?? bg?._element) as
    | HTMLImageElement
    | HTMLCanvasElement
    | undefined;
  if (!el || !elementPixelSize(el)) return null;
  return el;
}

function readFabricBackgroundElement(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fabricCanvas: any,
): HTMLImageElement | HTMLCanvasElement | null {
  return readRenderableElement(fabricCanvas?.backgroundImage);
}

/** toCanvasElement 中途抛错时，把被临时改掉的逻辑尺寸设回去 */
function restoreCanvasDimensions(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fabricCanvas: any,
  width: number,
  height: number,
) {
  const { cw, ch } = canvasLogicalSize(fabricCanvas);
  if (cw === width && ch === height) return;
  if (typeof fabricCanvas.setDimensions === "function") {
    fabricCanvas.setDimensions({ width, height });
  }
}

/**
 * 立刻把笔迹栅格化。必须在任何网络等待之前调用，避免保存过程中撤销或关闭把笔迹弄丢。
 */
function captureStrokeCanvas(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fabricCanvas: any,
  multiplier: number,
  quiet = false,
): HTMLCanvasElement | null {
  const previews = (fabricCanvas.getObjects?.() ?? []).filter(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj: any) => obj.isEraserPreview,
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  previews.forEach((obj: any) => fabricCanvas.remove(obj));

  const prevBg = fabricCanvas.backgroundImage;
  const active = fabricCanvas.getActiveObject?.();
  const { cw, ch } = canvasLogicalSize(fabricCanvas);
  fabricCanvas.discardActiveObject?.();
  fabricCanvas.backgroundImage = null;
  if (!quiet) fabricCanvas.renderAll();
  try {
    return fabricCanvas.toCanvasElement(multiplier) as HTMLCanvasElement;
  } catch (error) {
    console.error("Failed to rasterize strokes:", error);
    return null;
  } finally {
    restoreCanvasDimensions(fabricCanvas, cw, ch);
    fabricCanvas.backgroundImage = prevBg;
    if (active) fabricCanvas.setActiveObject?.(active);
    if (!quiet) fabricCanvas.renderAll();
  }
}

/** 源矩形超出位图时先裁进边界，避免部分浏览器抛 IndexSizeError */
function drawSourceClamped(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  maxW: number,
  maxH: number,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  let x = sx;
  let y = sy;
  let w = sw;
  let h = sh;
  if (x < 0) {
    w += x;
    x = 0;
  }
  if (y < 0) {
    h += y;
    y = 0;
  }
  if (x + w > maxW) w = maxW - x;
  if (y + h > maxH) h = maxH - y;
  if (w < 1 || h < 1 || dw < 1 || dh < 1) return;
  ctx.drawImage(source, x, y, w, h, dx, dy, dw, dh);
}

/**
 * 按原图像素导出：底图 1:1，笔迹从编辑坐标映射上去。
 * contain 输出整张原图；cover 输出当前可见裁切区域的原始分辨率。
 * 优先用已经挂上的底图元素，笔迹在知道尺寸后立刻截取。
 */
async function exportAtSourceResolution(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fabricCanvas: any,
  originalBackgroundUrl: string,
  fit: BackgroundFit,
  preparedBackground?: HTMLImageElement | HTMLCanvasElement | null,
): Promise<Blob | null> {
  const { cw, ch } = canvasLogicalSize(fabricCanvas);
  if (!cw || !ch) return null;

  let bgEl = preparedBackground ?? readFabricBackgroundElement(fabricCanvas);
  if (!bgEl) {
    bgEl = await loadImageElementForExport(getImageProxyUrl(originalBackgroundUrl));
  }
  const size = bgEl ? elementPixelSize(bgEl) : null;
  if (!bgEl || !size) return null;
  const { width: nw, height: nh } = size;
  const { scale, dx, dy } = backgroundPlacement(nw, nh, cw, ch, fit);
  if (!Number.isFinite(scale) || scale <= 0) return null;

  const strokeCanvas = captureStrokeCanvas(fabricCanvas, 1 / scale);
  if (!strokeCanvas) return null;

  const out = document.createElement("canvas");
  const ctx = out.getContext("2d");
  if (!ctx) return null;

  if (fit === "contain") {
    out.width = nw;
    out.height = nh;
    ctx.drawImage(bgEl, 0, 0, nw, nh);
    drawSourceClamped(
      ctx,
      strokeCanvas,
      strokeCanvas.width,
      strokeCanvas.height,
      dx / scale,
      dy / scale,
      nw,
      nh,
      0,
      0,
      nw,
      nh,
    );
  } else {
    const srcX = Math.max(0, -dx / scale);
    const srcY = Math.max(0, -dy / scale);
    const srcW = Math.min(nw - srcX, cw / scale);
    const srcH = Math.min(nh - srcY, ch / scale);
    const outW = Math.max(1, Math.round(srcW));
    const outH = Math.max(1, Math.round(srcH));
    out.width = outW;
    out.height = outH;
    drawSourceClamped(ctx, bgEl, nw, nh, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
    drawSourceClamped(
      ctx,
      strokeCanvas,
      strokeCanvas.width,
      strokeCanvas.height,
      0,
      0,
      strokeCanvas.width,
      strokeCanvas.height,
      0,
      0,
      outW,
      outH,
    );
  }

  return new Promise((resolve) => {
    out.toBlob((blob) => resolve(blob), "image/png");
  });
}

type Bounds = { left: number; top: number; width: number; height: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawableObjects(canvas: any) {
  return (canvas.getObjects?.() ?? []).filter(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj: any) => !obj.isEraserPreview,
  );
}

/** 预览时先藏起真笔迹，结束或切工具时必须放回来，否则笔迹会一直看不见 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function restoreEraserSuppressed(canvas: any) {
  for (const obj of canvas.getObjects?.() ?? []) {
    if (!obj.eraserSuppressed) continue;
    obj.visible = obj.eraserSuppressedWasVisible !== false;
    obj.eraserSuppressed = false;
    obj.dirty = true;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clearEraserPreview(canvas: any) {
  const previews = (canvas.getObjects?.() ?? []).filter(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj: any) => obj.isEraserPreview,
  );
  const hadHidden = (canvas.getObjects?.() ?? []).some(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj: any) => obj.eraserSuppressed,
  );
  restoreEraserSuppressed(canvas);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  previews.forEach((obj: any) => canvas.remove(obj));
  if (previews.length > 0 || hadHidden) canvas.renderAll();
}

function paintEraser(ctx: CanvasRenderingContext2D, points: number[], width: number) {
  ctx.globalCompositeOperation = "destination-out";
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (points.length < 4) {
    ctx.beginPath();
    ctx.arc(points[0], points[1], width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) {
    ctx.lineTo(points[i], points[i + 1]);
  }
  ctx.stroke();
}

function pointHitsBounds(x: number, y: number, bounds: Bounds, radius: number) {
  const right = bounds.left + bounds.width;
  const bottom = bounds.top + bounds.height;
  const nearestX = Math.min(Math.max(x, bounds.left), right);
  const nearestY = Math.min(Math.max(y, bounds.top), bottom);
  return Math.hypot(x - nearestX, y - nearestY) <= radius;
}

/** 采样笔迹，避免鼠标跳点时从标注中间穿过去却判成没碰到 */
function strokeHitsBounds(points: number[], width: number, bounds: Bounds) {
  if (points.length < 2 || bounds.width < 0 || bounds.height < 0) return false;
  const radius = width / 2;
  const step = Math.max(1, radius);
  if (points.length < 4) return pointHitsBounds(points[0], points[1], bounds, radius);
  for (let i = 2; i < points.length; i += 2) {
    const x0 = points[i - 2];
    const y0 = points[i - 1];
    const x1 = points[i];
    const y1 = points[i + 1];
    const segments = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let stepIndex = 0; stepIndex <= segments; stepIndex += 1) {
      const t = stepIndex / segments;
      if (pointHitsBounds(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, bounds, radius)) {
        return true;
      }
    }
  }
  return false;
}

function paintEraserOnShot(
  ctx: CanvasRenderingContext2D,
  shot: HTMLCanvasElement,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  canvas: any,
  points: number[],
  width: number,
) {
  const { cw, ch } = canvasLogicalSize(canvas);
  if (!cw || !ch) return;
  ctx.save();
  ctx.scale(shot.width / cw, shot.height / ch);
  paintEraser(ctx, points, width);
  ctx.restore();
}

/** 拖动时用挖空后的笔迹图做预览，不把实线写进历史 */
function showEraserPreview(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  canvas: any,
  points: number[],
  width: number,
) {
  restoreEraserSuppressed(canvas);
  const stale = (canvas.getObjects?.() ?? []).filter(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj: any) => obj.isEraserPreview,
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stale.forEach((obj: any) => canvas.remove(obj));
  if (points.length < 2) {
    canvas.renderAll();
    return;
  }
  const shot = captureStrokeCanvas(canvas, 1, true);
  const ctx = shot?.getContext("2d");
  if (!shot || !ctx) {
    canvas.renderAll();
    return;
  }
  paintEraserOnShot(ctx, shot, canvas, points, width);
  for (const obj of drawableObjects(canvas)) {
    if (obj.eraserSuppressed) continue;
    obj.eraserSuppressedWasVisible = obj.visible !== false;
    obj.eraserSuppressed = true;
    obj.visible = false;
  }
  try {
    const ImageClass = getFabricClass("Image");
    const { cw, ch } = canvasLogicalSize(canvas);
    const preview = new ImageClass(shot, {
      left: 0,
      top: 0,
      originX: "left",
      originY: "top",
      selectable: false,
      evented: false,
      objectCaching: false,
    });
    if (shot.width > 0 && shot.height > 0 && cw && ch) {
      preview.set({ scaleX: cw / shot.width, scaleY: ch / shot.height });
    }
    preview.isEraserPreview = true;
    canvas.add(preview);
  } catch (error) {
    restoreEraserSuppressed(canvas);
    console.error("Failed to show eraser preview:", error);
  }
  canvas.renderAll();
}

function inkBounds(source: HTMLCanvasElement) {
  const ctx = source.getContext("2d");
  if (!ctx || source.width < 1 || source.height < 1) return null;
  const { data, width, height } = ctx.getImageData(0, 0, source.width, source.height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** 只栅格化这一笔，避免没擦到的标注也被收成整张图 */
function rasterizeSingleObject(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  canvas: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  target: any,
) {
  const hidden: { obj: { visible: boolean }; visible: boolean }[] = [];
  for (const obj of drawableObjects(canvas)) {
    if (obj === target || obj.visible === false) continue;
    hidden.push({ obj, visible: obj.visible !== false });
    obj.visible = false;
  }
  try {
    return captureStrokeCanvas(canvas, 1, true);
  } finally {
    hidden.forEach(({ obj, visible }) => {
      obj.visible = visible;
    });
  }
}

// ==================== 主组件 ====================
export const NodeDrawingCanvas = forwardRef<
  NodeDrawingCanvasRef,
  NodeDrawingCanvasProps
>(function NodeDrawingCanvas(
  {
    width: propWidth,
    height: propHeight,
    enabled,
    tool = "select",
    strokeWidth = 2,
    strokeColor = "#000000",
    backgroundImageUrl,
    onToolChange,
    onBackgroundReadyChange,
    onBackgroundPaintedChange,
    backgroundFit = "cover",
    paintBackground = true,
    onHistoryChange,
    capturePointer = false,
  },
  ref
) {
  const t = useTranslations("flow");
  // ==================== 状态管理 ====================
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Dialog 内挂载 Fabric IText 隐藏输入框，避免落在 aria-hidden 的 body 下无法打字 */
  const hiddenTextareaHostRef = useRef<HTMLDivElement>(null);
  const fabricCanvasRef = useRef<InstanceType<typeof fabric.Canvas> | null>(null);
  const onBackgroundReadyChangeRef = useRef(onBackgroundReadyChange);
  const onBackgroundPaintedChangeRef = useRef(onBackgroundPaintedChange);
  const onHistoryChangeRef = useRef(onHistoryChange);
  /** 与 props 同步，供 exportToImage 内等待逻辑读取 */
  const backgroundImageUrlRef = useRef(backgroundImageUrl);
  const backgroundFitRef = useRef(backgroundFit);
  /** 画布节点底下已有原图时为 false，避免再画一层底图造成开关时闪烁 */
  const paintBackgroundRef = useRef(paintBackground);
  /** 底图 fromURL 明确失败时跳过后续「等底图」避免空等 15s，仍允许导出（可能仅笔迹） */
  const skipBackgroundWaitRef = useRef(false);
  /** 保留 Fabric 底图引用，文本编辑等操作后若丢失可恢复（避免预览变黑） */
  const backgroundImageObjectRef = useRef<InstanceType<typeof fabric.Image> | null>(null);

  useLayoutEffect(() => {
    onBackgroundReadyChangeRef.current = onBackgroundReadyChange;
    onBackgroundPaintedChangeRef.current = onBackgroundPaintedChange;
    onHistoryChangeRef.current = onHistoryChange;
    backgroundImageUrlRef.current = backgroundImageUrl;
    backgroundFitRef.current = backgroundFit;
    paintBackgroundRef.current = paintBackground;
  }, [onBackgroundReadyChange, onBackgroundPaintedChange, onHistoryChange, backgroundImageUrl, backgroundFit, paintBackground]);

  const notifyBackgroundReady = useCallback((ready: boolean) => {
    onBackgroundReadyChangeRef.current?.(ready);
  }, []);

  const notifyBackgroundPainted = useCallback((painted: boolean) => {
    onBackgroundPaintedChangeRef.current?.(painted);
  }, []);

  const ensureBackgroundImage = useCallback((canvas?: InstanceType<typeof fabric.Canvas> | null) => {
    if (!paintBackgroundRef.current) return;
    const target = canvas ?? fabricCanvasRef.current;
    if (!target) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = target as any;
    if (!c.backgroundImage && backgroundImageObjectRef.current) {
      c.backgroundImage = backgroundImageObjectRef.current;
      target.renderAll();
    }
  }, []);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const isDrawing = useRef(false);
  const startPos = useRef<{ x: number; y: number } | null>(null);
  const endPos = useRef<{ x: number; y: number } | null>(null);
  const currentShape = useRef<InstanceType<typeof fabric.Path> | InstanceType<typeof fabric.Rect> | InstanceType<typeof fabric.Circle> | null>(null);
  const currentPoints = useRef<number[]>([]);
  const eraserPreviewFrameRef = useRef(0);
  const textToolUsed = useRef(false); // 跟踪文本工具是否已使用（一次性创建）

  // 撤销/重做历史记录（参考示例代码）
  const historyRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);

  // ==================== 导出前等待底图（与「保存」按钮 onBackgroundReady 双保险） ====================
  const waitForBackgroundImage = useCallback(async (maxMs: number) => {
    if (skipBackgroundWaitRef.current) return true;
    const url = backgroundImageUrlRef.current;
    if (!url?.trim()) return true;
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      const c = fabricCanvasRef.current;
      if (
        isFabricBackgroundRenderable(c) ||
        isBackgroundObjectRenderable(backgroundImageObjectRef.current)
      ) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    return false;
  }, []);

  // ==================== 监听容器尺寸变化 ====================
  
  /**
   * 使用 ResizeObserver 监听容器尺寸变化
   */
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (width <= 0 || height <= 0) return;
      setContainerSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  // 使用容器尺寸或 props 中的尺寸
  const canvasWidth = propWidth || containerSize.width || 0;
  const canvasHeight = propHeight || containerSize.height || 0;

  // ==================== 工具函数（组件内部） ====================

  /**
   * 保存状态（参考示例代码第394行）
   */
  const emitHistory = useCallback(() => {
    onHistoryChangeRef.current?.({
      canUndo: historyRef.current.length > 1,
      canRedo: redoStackRef.current.length > 0,
    });
  }, []);

  const saveState = useCallback(() => {
    if (!fabricCanvasRef.current) return;
    
    // 使用 toJSON 方法，并排除背景图，避免撤销时影响背景图
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const canvas = fabricCanvasRef.current as any;
    const json = canvas.toJSON(['backgroundImage']); // 排除 backgroundImage
    
    if (historyRef.current.length > 0 && historyRef.current[historyRef.current.length - 1] === json) return;
    historyRef.current.push(json);
    redoStackRef.current = [];
    emitHistory();
  }, [emitHistory]);

  // ==================== 文本处理逻辑 ====================

  /**
   * 创建文本对象并设置事件监听
   */
  const createTextObject = useCallback((
    x: number,
    y: number,
    fabricCanvas: InstanceType<typeof fabric.Canvas>
  ) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fabricObj = fabric as any;
    const ITextClass = fabricObj.fabric?.IText || fabricObj.IText;
    
    if (!ITextClass) return;

    const textObj = new ITextClass(t("drawing.defaultText"), {
      left: x,
      top: y,
      fill: strokeColor,
      fontSize: fontSizeFromStroke(strokeWidth),
      fontFamily: DEFAULT_FONT_FAMILY,
      selectable: true,
      evented: true,
      // 必须挂在 Dialog 内部节点上：Radix 会给 Dialog 外 body 子节点加 aria-hidden，导致无法输入
      hiddenTextareaContainer: hiddenTextareaHostRef.current ?? undefined,
    });
    
    fabricCanvas.add(textObj);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fabricCanvas as any).setActiveObject(textObj);
    ensureBackgroundImage(fabricCanvas);
    fabricCanvas.renderAll();
    
    // 创建文本后，切换到 select 工具（参考示例代码第335行）
    onToolChange?.("select");

    window.setTimeout(() => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const editable = textObj as any;
        if (typeof editable.enterEditing === "function") {
          editable.enterEditing();
          if (typeof editable.selectAll === "function") {
            editable.selectAll();
          }
          // 再抢一次焦点，防止 Dialog FocusScope 抢回
          editable.hiddenTextarea?.focus?.();
        }
      } catch {
        // ignore
      } finally {
        ensureBackgroundImage(fabricCanvas);
        fabricCanvas.renderAll();
      }
    }, 0);
    
    let isSaved = false;

    /**
     * 保存文本（文本已经添加到 canvas，只需要保存状态）
     */
    const saveText = () => {
      if (isSaved) return;
      isSaved = true;
      
      // 文本已经添加到 canvas，只需要保存状态
      saveState();
      
      // 保存后重置文本工具使用状态，允许下次点击文本图标时再次创建
      textToolUsed.current = false;
      
      // 清理事件监听
      textObj.off("modified", handleTextModified);
      textObj.off("moved", handleTextModified);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (fabricCanvasRef.current as any)?.off("selection:cleared", handleDeselected);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (fabricCanvasRef.current as any)?.off("selection:created", handleSelectionCreated);
    };

    const handleTextModified = () => saveText();
    
    const handleDeselected = () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const activeObject = (fabricCanvasRef.current as any)?.getActiveObject();
      if (activeObject !== textObj) {
        saveText();
      }
    };
    
    const handleSelectionCreated = () => {
      setTimeout(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const activeObject = (fabricCanvasRef.current as any)?.getActiveObject();
        if (activeObject !== textObj) {
          saveText();
        }
      }, SELECTION_CHECK_DELAY);
    };
    
    textObj.on("modified", handleTextModified);
    textObj.on("moved", handleTextModified);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fabricCanvas as any).on("selection:cleared", handleDeselected);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fabricCanvas as any).on("selection:created", handleSelectionCreated);
  }, [strokeColor, strokeWidth, saveState, onToolChange, ensureBackgroundImage, t]);

  // ==================== Canvas 初始化 ====================

  /**
   * 初始化 Fabric Canvas
   */
  useEffect(() => {
    if (!canvasRef.current || fabricCanvasRef.current) return;
    // 等待容器尺寸确定
    if (canvasWidth === 0 || canvasHeight === 0) return;

    let isMounted = true;
    const CanvasClass = getFabricClass("Canvas");
    const fabricCanvas = new CanvasClass(canvasRef.current, {
      width: canvasWidth,
      height: canvasHeight,
      selection: false,
      renderOnAddRemove: true,
      enableRetinaScaling: true,
    });

    fabricCanvasRef.current = fabricCanvas;
    skipBackgroundWaitRef.current = false;
    backgroundImageObjectRef.current = null;

    // 监听对象修改事件（参考 HTML 文件第423行）
    // 当对象被移动/修改时，保存状态用于撤销/重做
    fabricCanvas.on("object:modified", saveState);

    // 加载背景图片。节点底下已经有原图时，保存不等这次解码：
    // 代理卡住时 Fabric 回调不会回来，保存会一直禁用。
    notifyBackgroundPainted(false);
    let saveUnlocked = false;
    let unlockTimer = 0;
    const unlockSave = (failed: boolean) => {
      if (!isMounted) return;
      if (failed) skipBackgroundWaitRef.current = true;
      if (saveUnlocked) return;
      saveUnlocked = true;
      window.clearTimeout(unlockTimer);
      notifyBackgroundReady(true);
    };
    unlockTimer = window.setTimeout(() => unlockSave(false), 4000);
    if (!paintBackgroundRef.current) {
      unlockSave(false);
    }
    if (backgroundImageUrl) {
      if (paintBackgroundRef.current && !saveUnlocked) {
        notifyBackgroundReady(false);
      }
      const proxyUrl = getImageProxyUrl(backgroundImageUrl);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fabricObj = fabric as any;
      const ImageFromURL = fabricObj.fabric?.Image?.fromURL;
      
      if (ImageFromURL && typeof ImageFromURL === 'function') {
        ImageFromURL(
          proxyUrl,
          (img: InstanceType<typeof fabric.Image> | null, isError?: boolean) => {
            if (!isMounted || !fabricCanvasRef.current) return;
            if (!img || isError) {
              console.warn("NodeDrawingCanvas: background image failed to load");
              unlockSave(true);
              return;
            }

            const applyOrRetry = () => {
              if (!isMounted || !fabricCanvasRef.current) return;
              try {
                const canvasInst = fabricCanvasRef.current;
                if (!applyBackgroundFit(img, canvasWidth, canvasHeight, backgroundFitRef.current)) {
                  const el = (img as unknown as { getElement?: () => HTMLImageElement }).getElement?.() ?? (img as unknown as { _element?: HTMLImageElement })._element;
                  if (el && !el.complete) {
                    const finish = () => {
                      el.onload = null;
                      el.onerror = null;
                      if (!isMounted || !fabricCanvasRef.current) return;
                      if (applyBackgroundFit(img, canvasWidth, canvasHeight, backgroundFitRef.current)) {
                        backgroundImageObjectRef.current = img;
                        if (paintBackgroundRef.current) {
                          fabricCanvasRef.current.backgroundImage = img;
                          fabricCanvasRef.current.renderAll();
                        }
                        unlockSave(false);
                        notifyBackgroundPainted(true);
                      } else {
                        console.warn(
                          "NodeDrawingCanvas: background image has no dimensions (check /api/oss/proxy or CORS)",
                        );
                        unlockSave(true);
                      }
                    };
                    el.onload = finish;
                    el.onerror = () => unlockSave(true);
                    return;
                  }
                  console.warn(
                    "NodeDrawingCanvas: background image has no dimensions (check /api/oss/proxy or CORS)",
                  );
                  unlockSave(true);
                  return;
                }
                backgroundImageObjectRef.current = img;
                if (paintBackgroundRef.current) {
                  canvasInst.backgroundImage = img;
                  canvasInst.renderAll();
                }
                unlockSave(false);
                notifyBackgroundPainted(true);
              } catch (err) {
                console.error("Error setting background image:", err);
                unlockSave(true);
              }
            };

            applyOrRetry();
          },
          { crossOrigin: "anonymous" }
        );
      } else {
        console.error('fabric.fabric.Image.fromURL is not available');
        unlockSave(true);
      }
    } else {
      unlockSave(false);
    }

    // 保存初始状态
    saveState();

    return () => {
      isMounted = false;
      window.clearTimeout(unlockTimer);
      if (eraserPreviewFrameRef.current) {
        window.cancelAnimationFrame(eraserPreviewFrameRef.current);
        eraserPreviewFrameRef.current = 0;
      }
      notifyBackgroundPainted(false);
      if (fabricCanvasRef.current) {
        // 清理事件监听
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (fabricCanvasRef.current as any).off("object:modified", saveState);
        try {
          fabricCanvasRef.current.dispose();
        } catch (err) {
          console.error('Error disposing fabric canvas:', err);
        }
        fabricCanvasRef.current = null;
      }
    };
  }, [canvasWidth, canvasHeight, backgroundImageUrl, backgroundFit, saveState, notifyBackgroundReady, notifyBackgroundPainted]);

  /**
   * 更新画布尺寸
   */
  useEffect(() => {
    if (fabricCanvasRef.current && canvasWidth > 0 && canvasHeight > 0) {
      fabricCanvasRef.current.setDimensions({ width: canvasWidth, height: canvasHeight });
    }
  }, [canvasWidth, canvasHeight]);


  /**
   * 监听工具变化，重置文本工具使用状态
   */
  useEffect(() => {
    // 当工具切换到文本工具时，重置使用状态
    if (tool === "text") {
      textToolUsed.current = false;
    }
  }, [tool]);

  /**
   * 根据工具状态更新画布的 selection 和对象的交互性（参考示例代码第203-208行）
   */
  useEffect(() => {
    const fabricCanvas = fabricCanvasRef.current;
    if (!fabricCanvas || !enabled) return;

    // 根据工具设置 selection（参考示例代码第204行）
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fabricCanvas as any).selection = tool === "select";

    if (tool !== "eraser") {
      if (eraserPreviewFrameRef.current) {
        window.cancelAnimationFrame(eraserPreviewFrameRef.current);
        eraserPreviewFrameRef.current = 0;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const canvasAny = fabricCanvas as any;
      const hadEraser = (canvasAny.getObjects?.() ?? []).some(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (obj: any) => obj.isEraserPreview || obj.eraserSuppressed,
      );
      clearEraserPreview(canvasAny);
      if (hadEraser) {
        isDrawing.current = false;
        currentPoints.current = [];
        currentShape.current = null;
      }
    }

    // 更新所有对象的交互性（参考示例代码第205-208行）
    // 使用 set() 方法确保属性更新生效，并调用 setCoords() 更新交互区域
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fabricCanvas.getObjects().forEach((obj: any) => {
      if (obj.isEraserPreview) return;
      if (tool === "select") {
        // select 模式下，所有对象都可选中和交互
        obj.set({
          selectable: true,
          evented: true,
        });
        // 更新对象的坐标和交互区域，确保可以正确选中
        obj.setCoords();
      } else if (tool === "eraser" || !isTextObject(obj)) {
        // 橡皮擦需要盖住文本；其他绘制工具里文本仍可点选
        obj.set({
          selectable: false,
          evented: false,
        });
      } else {
        obj.set({
          selectable: true,
          evented: true,
        });
        obj.setCoords();
      }
    });

    ensureBackgroundImage(fabricCanvas);
    fabricCanvas.renderAll();
  }, [tool, enabled, ensureBackgroundImage]);

  /**
   * 有选中标注时，颜色和笔宽改的是这块标注；没选中时只作为下一笔的默认值。
   */
  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const canvas = fabricCanvasRef.current as any;
    if (!canvas) return;
    const active = canvas.getActiveObject?.();
    if (!active || !applyMarkStyle(active, strokeColor, strokeWidth)) return;
    if (typeof canvas.requestRenderAll === "function") canvas.requestRenderAll();
    else canvas.renderAll();
    saveState();
  }, [strokeColor, strokeWidth, enabled, saveState]);

  /**
   * 选择模式下 Delete / Backspace 只删选中标注。
   * 画笔模式里 React Flow 的删节点已经关掉，这里补上标注删除。
   */
  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target;
      const host = hiddenTextareaHostRef.current;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable) &&
        !(host && host.contains(target))
      ) {
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const canvas = fabricCanvasRef.current as any;
      if (!canvas) return;
      const active = canvas.getActiveObject?.();
      if (!active || active.isEraserPreview || active.isEditing) return;

      event.preventDefault();
      event.stopPropagation();

      if (active.type === "activeSelection" && typeof active.forEachObject === "function") {
        const children: unknown[] = [];
        active.forEachObject((child: unknown) => children.push(child));
        canvas.discardActiveObject();
        children.forEach((child) => canvas.remove(child));
      } else {
        canvas.remove(active);
        canvas.discardActiveObject();
      }
      if (typeof canvas.requestRenderAll === "function") canvas.requestRenderAll();
      else canvas.renderAll();
      saveState();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, saveState]);

  // ==================== 鼠标事件处理 ====================

  /**
   * 处理文本工具点击
   */
  const handleTextToolClick = useCallback((
    e: DrawingInputEvent,
    fabricCanvas: InstanceType<typeof fabric.Canvas>
  ) => {
    // 如果已经创建过文本，不再创建新文本
    if (textToolUsed.current) {
      return true;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const target = (fabricCanvas as any).findTarget(e.nativeEvent, false);
    
    // 如果点击的是已存在的文本对象，选中它（但不创建新文本）
    if (target && isTextObject(target)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (fabricCanvas as any).setActiveObject(target);
      fabricCanvas.renderAll();
      textToolUsed.current = true; // 标记已使用
      return true;
    }
    
    // 创建新文本对象
    const pointer = fabricCanvas.getPointer(e.nativeEvent);
    createTextObject(pointer.x, pointer.y, fabricCanvas);
    textToolUsed.current = true; // 标记已使用
    return true;
  }, [createTextObject]);

  const scheduleEraserPreview = useCallback(() => {
    if (eraserPreviewFrameRef.current) return;
    eraserPreviewFrameRef.current = window.requestAnimationFrame(() => {
      eraserPreviewFrameRef.current = 0;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const canvas = fabricCanvasRef.current as any;
      if (!canvas || !isDrawing.current || currentPoints.current.length < 2) return;
      showEraserPreview(canvas, currentPoints.current.slice(), strokeWidth);
    });
  }, [strokeWidth]);

  /**
   * 发布版 fabric 不含 EraserBrush。只把被擦到的标注收成它自己的小图，
   * 没碰到的仍保持矢量，方便继续改色、改粗细和删除。
   */
  const commitEraser = useCallback((points: number[], width: number) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const canvas = fabricCanvasRef.current as any;
    if (!canvas) return;
    clearEraserPreview(canvas);

    const drawable = drawableObjects(canvas);
    if (points.length < 2 || drawable.length === 0) {
      canvas.renderAll();
      return;
    }

    const hits = drawable.filter((obj: { getBoundingRect?: (absolute: boolean, calculate: boolean) => Bounds }) => {
      const bounds = obj.getBoundingRect?.(true, true);
      return !!bounds && strokeHitsBounds(points, width, bounds);
    });
    if (hits.length === 0) {
      canvas.renderAll();
      return;
    }

    const { cw, ch } = canvasLogicalSize(canvas);
    let changed = false;
    for (const obj of hits) {
      try {
        const bounds = obj.getBoundingRect(true, true) as Bounds;
        const shot = rasterizeSingleObject(canvas, obj);
        if (!shot || !cw || !ch) continue;
        const pixelX = shot.width / cw;
        const pixelY = shot.height / ch;
        const pad = 2;
        const sx = Math.max(0, Math.floor((bounds.left - pad) * pixelX));
        const sy = Math.max(0, Math.floor((bounds.top - pad) * pixelY));
        const sw = Math.min(shot.width - sx, Math.ceil((bounds.width + pad * 2) * pixelX));
        const sh = Math.min(shot.height - sy, Math.ceil((bounds.height + pad * 2) * pixelY));
        if (sw < 1 || sh < 1) continue;
        const cropped = document.createElement("canvas");
        cropped.width = sw;
        cropped.height = sh;
        const croppedCtx = cropped.getContext("2d");
        if (!croppedCtx) continue;
        croppedCtx.drawImage(shot, sx, sy, sw, sh, 0, 0, sw, sh);
        const before = croppedCtx.getImageData(0, 0, sw, sh).data;
        const cropLeft = sx / pixelX;
        const cropTop = sy / pixelY;
        croppedCtx.save();
        croppedCtx.scale(pixelX, pixelY);
        croppedCtx.translate(-cropLeft, -cropTop);
        paintEraser(croppedCtx, points, width);
        croppedCtx.restore();
        const after = croppedCtx.getImageData(0, 0, sw, sh).data;
        let erasedPixel = false;
        for (let i = 3; i < before.length; i += 4) {
          if (after[i] < before[i]) {
            erasedPixel = true;
            break;
          }
        }
        // 只穿过空心区域时像素没变，保留原来的矢量标注
        if (!erasedPixel) continue;
        const ink = inkBounds(cropped);
        if (!ink) {
          canvas.remove(obj);
          changed = true;
          continue;
        }
        const tight = document.createElement("canvas");
        tight.width = ink.width;
        tight.height = ink.height;
        tight.getContext("2d")?.drawImage(
          cropped,
          ink.x,
          ink.y,
          ink.width,
          ink.height,
          0,
          0,
          ink.width,
          ink.height,
        );
        const ImageClass = getFabricClass("Image");
        const piece = new ImageClass(tight, {
          left: (sx + ink.x) / pixelX,
          top: (sy + ink.y) / pixelY,
          originX: "left",
          originY: "top",
          scaleX: 1 / pixelX,
          scaleY: 1 / pixelY,
          selectable: false,
          evented: false,
          objectCaching: false,
        });
        const index = canvas.getObjects().indexOf(obj);
        canvas.remove(obj);
        canvas.add(piece);
        // 擦过的标注仍留在原来的叠放层，避免盖住后画的笔迹
        if (index >= 0 && typeof canvas.moveTo === "function") {
          canvas.moveTo(piece, index);
        }
        changed = true;
      } catch (error) {
        console.error("Failed to erase mark:", error);
      }
    }
    canvas.renderAll();
    if (changed) saveState();
  }, [saveState]);

  /**
   * 鼠标按下事件
   */
  const handleMouseDown = useCallback(
    (e: DrawingInputEvent) => {
      if (!enabled || !fabricCanvasRef.current) return;

      const fabricCanvas = fabricCanvasRef.current;

      // select 模式下，不处理绘制，让 Fabric.js 处理选择（参考示例代码第304行）
      if (tool === "select") {
        return;
      }

      const pointer = fabricCanvas.getPointer(e.nativeEvent);
      const { x, y } = pointer;

      if (tool === "eraser") {
        isDrawing.current = true;
        currentPoints.current = [x, y];
        scheduleEraserPreview();
        return;
      }

      // 文本工具特殊处理
      if (tool === "text") {
        handleTextToolClick(e, fabricCanvas);
        return;
      }

      // 非文本工具模式下，如果点击的是文本对象，选中它（不进行绘制）
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const target = (fabricCanvas as any).findTarget(e.nativeEvent, false);
      if (target && isTextObject(target)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (fabricCanvas as any).setActiveObject(target);
        fabricCanvas.renderAll();
        return; // 不进行绘制操作
      }

      // 其他工具处理
      isDrawing.current = true;
      startPos.current = { x, y };

      if (tool === "pen") {
        currentPoints.current = [x, y];
      } else {
        // 直接创建临时形状（参考示例代码）
        const commonOptions = {
          left: x,
          top: y,
          stroke: strokeColor,
          strokeWidth,
          fill: "transparent",
          selectable: false,
          evented: false,
        };

        if (tool === "rectangle") {
          const RectClass = getFabricClass("Rect");
          currentShape.current = new RectClass({
            ...commonOptions,
            width: 0,
            height: 0,
          });
        } else if (tool === "circle") {
          const CircleClass = getFabricClass("Circle");
          currentShape.current = new CircleClass({
            ...commonOptions,
            radius: 0,
            originX: "center",
            originY: "center",
          });
        } else if (tool === "arrow") {
          const arrowPath = createArrowPath(x, y, x, y, arrowHeadLength(strokeWidth));
          const PathClass = getFabricClass("Path");
          currentShape.current = new PathClass(arrowPath, {
            ...commonOptions,
            fill: strokeColor,
          });
        }

        if (currentShape.current) {
          fabricCanvas.add(currentShape.current);
        }
      }
    },
    [enabled, tool, strokeColor, strokeWidth, handleTextToolClick, scheduleEraserPreview]
  );

  /**
   * 鼠标移动事件
   */
  const handleMouseMove = useCallback(
    (e: DrawingInputEvent) => {
      if (!enabled || !isDrawing.current || !fabricCanvasRef.current) return;
      if (tool === "text") return;

      const fabricCanvas = fabricCanvasRef.current;
      const pointer = fabricCanvas.getPointer(e.nativeEvent);
      const { x, y } = pointer;
      endPos.current = { x, y };

      if (tool === "eraser") {
        currentPoints.current.push(x, y);
        scheduleEraserPreview();
        return;
      }

      if (tool === "pen") {
        currentPoints.current.push(x, y);

        if (currentShape.current) {
          fabricCanvas.remove(currentShape.current);
        }

        const pathData = pointsToSVGPath(currentPoints.current);
        const PathClass = getFabricClass("Path");
        const path = new PathClass(pathData, {
          stroke: strokeColor,
          strokeWidth,
          fill: "",
          strokeLineCap: "round",
          strokeLineJoin: "round",
          selectable: false,
          evented: false,
        });

        currentShape.current = path;
        fabricCanvas.add(path);
        fabricCanvas.renderAll();
      } else if (currentShape.current && startPos.current) {
        const { x: startX, y: startY } = startPos.current;
        const width = x - startX;
        const height = y - startY;

        if (tool === "rectangle") {
          currentShape.current.set({
            left: Math.min(startX, x),
            top: Math.min(startY, y),
            width: Math.abs(width),
            height: Math.abs(height),
          });
        } else if (tool === "circle") {
          const radius = Math.min(Math.abs(width), Math.abs(height)) / 2;
          currentShape.current.set({
            left: startX + width / 2,
            top: startY + height / 2,
            radius,
          });
        } else if (tool === "arrow") {
          const arrowPath = createArrowPath(
            startX,
            startY,
            x,
            y,
            arrowHeadLength(strokeWidth),
          );
          fabricCanvas.remove(currentShape.current);
          const PathClass = getFabricClass("Path");
          const path = new PathClass(arrowPath, {
            stroke: strokeColor,
            strokeWidth,
            fill: strokeColor,
            selectable: false,
            evented: false,
          });
          currentShape.current = path;
          fabricCanvas.add(path);
        }

        fabricCanvas.renderAll();
      }
    },
    [enabled, tool, strokeColor, strokeWidth, scheduleEraserPreview]
  );

  /**
   * 鼠标抬起事件（统一处理所有工具的有效性检查）
   */
  const handleMouseUp = useCallback(() => {
    if (!enabled || !isDrawing.current) return;

    isDrawing.current = false;

    if (tool === "eraser") {
      if (eraserPreviewFrameRef.current) {
        window.cancelAnimationFrame(eraserPreviewFrameRef.current);
        eraserPreviewFrameRef.current = 0;
      }
      const points = currentPoints.current.slice();
      currentPoints.current = [];
      currentShape.current = null;
      startPos.current = null;
      endPos.current = null;
      commitEraser(points, strokeWidth);
      return;
    }

    let shouldSave = false;

    // 统一检查所有工具的有效性
    if (tool === "pen") {
      // 画笔：检查点数是否足够（至少 2 个点，即 4 个坐标值）
      if (currentPoints.current.length >= 4) {
        shouldSave = true;
      }
    } else if (currentShape.current && startPos.current && endPos.current) {
      const { x: startX, y: startY } = startPos.current;
      const { x: endX, y: endY } = endPos.current;
      const width = endX - startX;
      const height = endY - startY;
      const distance = Math.sqrt(width * width + height * height);

      if (tool === "arrow") {
        // 箭头要比头部更长，避免箭头折回起点
        if (distance >= arrowHeadLength(strokeWidth)) {
          shouldSave = true;
        }
      } else if (tool === "rectangle" || tool === "circle") {
        // 矩形/圆形：检查尺寸是否足够（至少 5 像素）
        if (Math.abs(width) >= 5 && Math.abs(height) >= 5) {
          shouldSave = true;
        }
      }
    }

    // 如果无效，移除对象
    if (!shouldSave && currentShape.current && fabricCanvasRef.current) {
      fabricCanvasRef.current.remove(currentShape.current);
    }

    // 如果有效，保存状态
    if (shouldSave) {
      saveState();
    }

    // 重置状态
    currentPoints.current = [];
    currentShape.current = null;
    startPos.current = null;
    endPos.current = null;
  }, [enabled, tool, saveState, strokeWidth, commitEraser]);

  // ==================== 暴露给父组件的方法 ====================

  useImperativeHandle(
    ref,
    () => ({
      clear: () => {
        if (!fabricCanvasRef.current) return;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const canvas = fabricCanvasRef.current as any;
        // fabric.clear() 会清掉 backgroundImage，需手动恢复，否则预览变黑
        const currentBackgroundImage =
          canvas.backgroundImage ?? backgroundImageObjectRef.current;
        canvas.clear();
        if (currentBackgroundImage) {
          backgroundImageObjectRef.current = currentBackgroundImage;
          if (paintBackgroundRef.current) {
            canvas.backgroundImage = currentBackgroundImage;
          }
        }
        fabricCanvasRef.current.renderAll();
        historyRef.current = [];
        redoStackRef.current = [];
        saveState();
      },
      undo: () => {
        if (historyRef.current.length <= 1 || !fabricCanvasRef.current) return;
        
        // 保存当前的背景图引用
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const canvas = fabricCanvasRef.current as any;
        const currentBackgroundImage = paintBackgroundRef.current
          ? canvas.backgroundImage
          : null;
        
        redoStackRef.current.push(historyRef.current.pop()!);
        if (historyRef.current.length > 0) {
          // 在 loadFromJSON 之前先设置背景图，这样加载时背景图就已经存在
          if (currentBackgroundImage) {
            canvas.backgroundImage = currentBackgroundImage;
          }
          
          // loadFromJSON 会自动调用 renderAll()，不需要手动调用
          canvas.loadFromJSON(
            historyRef.current[historyRef.current.length - 1],
            () => {
              // loadFromJSON 已经自动渲染了，如果背景图被清除，在这里恢复
              if (fabricCanvasRef.current && currentBackgroundImage) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const canvasAfterLoad = fabricCanvasRef.current as any;
                if (!canvasAfterLoad.backgroundImage) {
                  canvasAfterLoad.backgroundImage = currentBackgroundImage;
                  // 只有在背景图被清除时才需要重新渲染
                  fabricCanvasRef.current.renderAll();
                }
              }
            }
          );
        } else {
          // 如果历史记录为空，清空画布但保留背景图
          canvas.clear();
          if (currentBackgroundImage) {
            canvas.backgroundImage = currentBackgroundImage;
          }
          // clear() 后需要手动渲染
          fabricCanvasRef.current.renderAll();
        }
        emitHistory();
      },
      redo: () => {
        if (redoStackRef.current.length === 0 || !fabricCanvasRef.current) return;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const canvas = fabricCanvasRef.current as any;
        const currentBackgroundImage = paintBackgroundRef.current
          ? canvas.backgroundImage
          : null;
        const nextState = redoStackRef.current.pop()!;
        historyRef.current.push(nextState);

        if (currentBackgroundImage) {
          canvas.backgroundImage = currentBackgroundImage;
        }
        canvas.loadFromJSON(nextState, () => {
          if (fabricCanvasRef.current && currentBackgroundImage) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const canvasAfterLoad = fabricCanvasRef.current as any;
            if (!canvasAfterLoad.backgroundImage) {
              canvasAfterLoad.backgroundImage = currentBackgroundImage;
              fabricCanvasRef.current.renderAll();
            }
          }
        });
        emitHistory();
      },
      hasDrawings: () => {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const objects = (canvas as any).getObjects?.() ?? [];
        return objects.length > 0;
      },
      exportToImage: async () => {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return null;

        const bgUrl = (backgroundImageUrlRef.current || '').trim();
        const needBackground = !!bgUrl;

        if (needBackground) {
          await waitForBackgroundImage(15_000);
          canvas.renderAll();

          const native = await exportAtSourceResolution(
            canvas,
            bgUrl,
            backgroundFitRef.current,
            readRenderableElement(backgroundImageObjectRef.current),
          );
          if (native) return native;

          if (isFabricBackgroundRenderable(canvas)) {
            try {
              canvas.renderAll();
              const dataUrl = canvas.toDataURL({
                format: "png",
                quality: 1,
                multiplier: EXPORT_MULTIPLIER,
              });
              const response = await fetch(dataUrl);
              return await response.blob();
            } catch (error) {
              console.error("Failed to export canvas:", error);
              const composite = await exportCompositeCanvas(canvas, bgUrl, backgroundFitRef.current);
              if (composite) return composite;
              return null;
            }
          }

          const composite = await exportCompositeCanvas(canvas, bgUrl, backgroundFitRef.current);
          if (composite) return composite;
          return null;
        }

        try {
          canvas.renderAll();
          const dataUrl = canvas.toDataURL({
            format: "png",
            quality: 1,
            multiplier: EXPORT_MULTIPLIER,
          });
          const response = await fetch(dataUrl);
          return await response.blob();
        } catch (error) {
          console.error("Failed to export canvas:", error);
          return null;
        }
      },
    }),
    [saveState, waitForBackgroundImage, emitHistory]
  );

  // ==================== 渲染 ====================

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 z-20 h-full w-full"
      style={{ pointerEvents: enabled ? "auto" : "none" }}
      onMouseDown={capturePointer ? undefined : handleMouseDown}
      onMouseMove={capturePointer ? undefined : handleMouseMove}
      onMouseUp={capturePointer ? undefined : handleMouseUp}
      onMouseLeave={capturePointer ? undefined : handleMouseUp}
      onPointerDown={
        capturePointer
          ? (event) => {
              if (tool !== "select" && tool !== "text") {
                event.currentTarget.setPointerCapture(event.pointerId);
              }
              handleMouseDown(event);
            }
          : undefined
      }
      onPointerMove={capturePointer ? handleMouseMove : undefined}
      onPointerUp={
        capturePointer
          ? (event) => {
              handleMouseMove(event);
              handleMouseUp();
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }
          : undefined
      }
      onPointerCancel={
        capturePointer
          ? (event) => {
              handleMouseUp();
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }
          : undefined
      }
    >
      <canvas
        ref={canvasRef}
        style={{
          cursor: enabled ? "crosshair" : "default",
          touchAction: "none",
          display: "block",
          width: "100%",
          height: "100%",
          background: "transparent",
        }}
      />
      {/* 零尺寸宿主：IText 隐藏输入框挂在此，留在 Dialog 内以免被 aria-hidden */}
      <div
        ref={hiddenTextareaHostRef}
        className="pointer-events-none absolute left-0 top-0 overflow-hidden"
        style={{ width: 0, height: 0 }}
        aria-hidden={false}
      />
    </div>
  );
});
