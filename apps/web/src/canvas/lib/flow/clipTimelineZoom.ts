export const CLIP_TIMELINE_MIN_ZOOM = 1;
export const CLIP_TIMELINE_MAX_ZOOM = 32;
export const CLIP_TIMELINE_FRAME_PX = 48;
/** 默认缩放：轨道宽度对应这么多秒，短视频不再被拉满整条时间线。 */
export const CLIP_TIMELINE_DEFAULT_SPAN_SECONDS = 60;
/** 再放大也至少露出这么多秒，避免刻度只剩 00:00。 */
export const CLIP_TIMELINE_MIN_VISIBLE_SECONDS = 5;
const ZOOM_STEP = 1.15;

/** 放大上限：视口里至少还剩 5 秒，和片段总长无关。 */
export function clipTimelineZoomLimit(totalDuration: number): number {
  void totalDuration;
  return Math.min(
    CLIP_TIMELINE_MAX_ZOOM,
    CLIP_TIMELINE_DEFAULT_SPAN_SECONDS / CLIP_TIMELINE_MIN_VISIBLE_SECONDS,
  );
}

export function clipTimelineSafeZoom(zoom: number, totalDuration: number): number {
  const limit = clipTimelineZoomLimit(totalDuration);
  const safe = Number.isFinite(zoom) && zoom > 0 ? zoom : CLIP_TIMELINE_MIN_ZOOM;
  return Math.min(limit, Math.max(CLIP_TIMELINE_MIN_ZOOM, safe));
}

export function clipTimelineWheelAction(params: {
  deltaX: number;
  deltaY: number;
  ctrlKey: boolean;
  metaKey?: boolean;
}): { type: "zoom"; deltaY: number } | { type: "pan"; delta: number } {
  const deltaX = Number.isFinite(params.deltaX) ? params.deltaX : 0;
  const deltaY = Number.isFinite(params.deltaY) ? params.deltaY : 0;
  if (params.ctrlKey || params.metaKey) {
    return { type: "zoom", deltaY: deltaY || deltaX };
  }
  const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
  return { type: "pan", delta };
}

export function clipTimelineScrollLeft(
  current: number,
  delta: number,
  maxScroll: number,
): number {
  const next = (Number.isFinite(current) ? current : 0) + (Number.isFinite(delta) ? delta : 0);
  const limit = Number.isFinite(maxScroll) && maxScroll > 0 ? maxScroll : 0;
  return Math.min(limit, Math.max(0, next));
}

/** 画布缩放后，鼠标相对内容左边的距离要换回节点内部坐标。 */
export function clientXToLocalX(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  offsetWidth: number,
): number {
  const scale =
    offsetWidth > 0 && rectWidth > 0 ? rectWidth / offsetWidth : 1;
  if (!(scale > 0)) return 0;
  return (clientX - rectLeft) / scale;
}

export function nextClipTimelineZoom(current: number, deltaY: number): number {
  const safe = Number.isFinite(current) && current > 0 ? current : CLIP_TIMELINE_MIN_ZOOM;
  if (!Number.isFinite(deltaY) || deltaY === 0) return safe;
  const next = safe * (deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
  return Math.min(CLIP_TIMELINE_MAX_ZOOM, Math.max(CLIP_TIMELINE_MIN_ZOOM, next));
}

/** 缩放 1 时，轨道宽度刚好表示默认秒数。 */
export function clipTimelinePxPerSecond(trackWidth: number, zoom: number): number {
  if (!(trackWidth > 0)) return 0;
  const safeZoom = Math.min(
    CLIP_TIMELINE_MAX_ZOOM,
    Math.max(CLIP_TIMELINE_MIN_ZOOM, Number.isFinite(zoom) ? zoom : CLIP_TIMELINE_MIN_ZOOM),
  );
  return (trackWidth / CLIP_TIMELINE_DEFAULT_SPAN_SECONDS) * safeZoom;
}

/** 内容至少铺满轨道；片段比默认秒数更长时才变宽，后面可以滚动。 */
export function clipTimelineContentWidth(
  trackWidth: number,
  zoom: number,
  totalDuration: number,
  extraPx = 0,
): number {
  if (!(trackWidth > 0)) return 0;
  const px = clipTimelinePxPerSecond(trackWidth, zoom);
  const durationPx = (totalDuration > 0 ? totalDuration : 0) * px;
  const extra = Number.isFinite(extraPx) && extraPx > 0 ? extraPx : 0;
  return Math.max(trackWidth, durationPx + extra);
}

const RULER_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const MIN_LABEL_PX = 64;

/** 刻度间距跟着缩放变。最细 1 秒，再放大也不会出现小数秒。 */
export function resolveClipTimelineRulerStep(pxPerSecond: number): number {
  const px = Number.isFinite(pxPerSecond) && pxPerSecond > 0 ? pxPerSecond : 1;
  for (const step of RULER_STEPS) {
    if (step * px >= MIN_LABEL_PX) return step;
  }
  return RULER_STEPS[RULER_STEPS.length - 1];
}

/** 只画整步刻度。末尾加号占的空白不另标一个四舍五入时间。 */
export function clipTimelineRulerMarks(
  duration: number,
  pxPerSecond: number,
): number[] {
  if (!(duration > 0)) return [0];
  const step = resolveClipTimelineRulerStep(pxPerSecond);
  const marks = [0];
  const count = Math.floor((duration + 1e-6) / step);
  for (let index = 1; index <= count; index++) {
    const time = Math.round(index * step * 1000) / 1000;
    if (time <= 0 || time > duration + 1e-6) continue;
    marks.push(time);
  }
  return marks;
}

/**
 * 主刻度之间的短刻度。主刻度 ≥5 秒时每 1/5 一格，否则每 1 秒一格。
 * 最细仍是 1 秒，不画小数秒。
 */
export function clipTimelineMinorMarks(
  duration: number,
  majorStep: number,
  majors: number[],
): number[] {
  if (!(duration > 0) || !(majorStep > 1)) return [];
  const step = majorStep >= 5 ? majorStep / 5 : 1;
  if (!(step > 0) || step >= majorStep) return [];
  const marks: number[] = [];
  const count = Math.floor((duration + 1e-6) / step);
  for (let index = 0; index <= count; index++) {
    const time = Math.round(index * step * 1000) / 1000;
    if (time < 0 || time > duration + 1e-6) continue;
    if (majors.some((mark) => Math.abs(mark - time) < step * 0.25)) continue;
    marks.push(time);
  }
  return marks;
}

export function formatClipTimelineRulerLabel(seconds: number, step: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safe / 60);
  const remain = safe - minutes * 60;
  const showFraction = step < 1 && Math.abs(remain - Math.round(remain)) > 0.05;
  if (showFraction) {
    const text = remain.toFixed(1);
    const [whole, fraction] = text.split(".");
    return `${String(minutes).padStart(2, "0")}:${whole.padStart(2, "0")}.${fraction}`;
  }
  if (Math.round(remain) >= 60) {
    return `${String(minutes + 1).padStart(2, "0")}:00`;
  }
  const secs = Math.round(remain);
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function clipTimelineZoomScrollLeft(params: {
  time: number;
  pxPerSecond: number;
  offsetX: number;
}): number {
  const { time, pxPerSecond, offsetX } = params;
  if (!(pxPerSecond > 0)) return 0;
  const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
  return safeTime * pxPerSecond - offsetX;
}

function positiveDurations(durations: number[]): number[] {
  return durations.map((duration) =>
    Number.isFinite(duration) && duration > 0 ? duration : 0,
  );
}

/**
 * 实心播放头的像素位置。时间和片段用同一套 px，缩放后仍停在原来的时间上。
 * 最远只到最后一段的右边缘，不会画进后面的空白。
 */
export function clipTimelinePlayheadX(
  time: number,
  durations: number[],
  pxPerSecond: number,
  gapPx = 0,
): number {
  const spans = positiveDurations(durations);
  if (!(pxPerSecond > 0) || spans.length === 0) return 0;
  const total = spans.reduce((sum, span) => sum + span, 0);
  const safe = Math.min(Math.max(Number.isFinite(time) ? time : 0, 0), total);
  const gap = Number.isFinite(gapPx) && gapPx > 0 ? gapPx : 0;
  let elapsed = 0;
  let x = 0;
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index];
    const width = span * pxPerSecond;
    const end = elapsed + span;
    if (safe < end || index === spans.length - 1) {
      const frac =
        span > 0 ? Math.min(Math.max((safe - elapsed) / span, 0), 1) : 0;
      return x + frac * width;
    }
    elapsed = end;
    x += width + gap;
  }
  return x;
}

/** 把点击位置换回时间。点在最后一段右边时，停在总时长，不越过最后一段。 */
export function clipTimelineTimeAtX(
  x: number,
  durations: number[],
  pxPerSecond: number,
  gapPx = 0,
): number {
  const spans = positiveDurations(durations);
  if (!(pxPerSecond > 0) || spans.length === 0) return 0;
  const safeX = Math.max(0, Number.isFinite(x) ? x : 0);
  const gap = Number.isFinite(gapPx) && gapPx > 0 ? gapPx : 0;
  let elapsed = 0;
  let cursor = 0;
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index];
    const width = span * pxPerSecond;
    const right = cursor + width;
    if (safeX < right || index === spans.length - 1) {
      const frac =
        width > 0 ? Math.min(Math.max((safeX - cursor) / width, 0), 1) : 0;
      return elapsed + frac * span;
    }
    if (safeX < right + gap) return elapsed + span;
    elapsed += span;
    cursor = right + gap;
  }
  return elapsed;
}
