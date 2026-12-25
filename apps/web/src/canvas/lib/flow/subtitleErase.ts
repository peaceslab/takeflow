import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import { resolveCanvasNodeFollowStyle } from "@canvas/lib/flow/canvasNodeFollowStyle";

/**
 * 字幕擦除（火山 AI MediaKit 精细化版）前端契约与纯函数。
 *
 * 坐标一律以视频 `object-contain` 后的真实内容区为基准归一化到 [0,1]，
 * 容器黑边不参与计算，避免把黑边坐标发给供应商。
 */

export type SubtitleEraseMode = "Subtitle" | "Text";
export type SubtitleEraseOutputMode = "Quality" | "Size";
export type SubtitleEraseTimeMode = "selected" | "skip";

export interface NormalizedSubtitleEraseRect {
  topLeftX: number;
  topLeftY: number;
  bottomRightX: number;
  bottomRightY: number;
}

export interface SubtitleEraseTimeSegment {
  startTime: number;
  endTime: number;
}

export interface SubtitleEraseTimeFilter {
  mode: SubtitleEraseTimeMode;
  segments: SubtitleEraseTimeSegment[];
}

export interface SubtitleEraseSubtitleFilter {
  minTextHeightRatio: number;
  maxTextHeightRatio: number;
  centerOffsetRatio: number;
}

export interface SubtitleEraseDraft {
  modelVersion: "v5";
  mode: SubtitleEraseMode;
  outputEncodeMode: SubtitleEraseOutputMode;
  eraseRatioLocations: NormalizedSubtitleEraseRect[];
  timeSegmentFilter?: SubtitleEraseTimeFilter;
  subtitleFilter: SubtitleEraseSubtitleFilter;
}

export interface DisplaySize {
  width: number;
  height: number;
}

export interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MAX_SUBTITLE_ERASE_REGIONS = 20;
/** 区域最小边长占视频内容区的比例，过小的拖拽视为误触 */
export const MIN_SUBTITLE_ERASE_RECT_RATIO = 0.01;
/** 下游专用视频处理结果节点，不走带生成面板的 videoNode，也不冒充 uploadNode */
export const SUBTITLE_ERASE_RESULT_NODE_TYPE = "processedVideoNode" as const;

export function createSubtitleEraseResultNodeData(t?: CanvasToolsT) {
  return {
    name: canvasText(t, "names.erase", "字幕擦除结果"),
    status: "pending" as const,
  };
}

/** 下游结果节点在任务回写媒体前应显示视频生成占位 */
export function isSubtitleEraseResultGenerating(data: {
  task_id?: unknown;
  status?: unknown;
  result?: unknown;
}): boolean {
  const taskId = typeof data.task_id === "string" ? data.task_id : "";
  if (!taskId) return false;
  if (data.result) return false;
  return data.status === "pending" || data.status === "processing";
}

export const DEFAULT_SUBTITLE_ERASE_DRAFT: SubtitleEraseDraft = {
  modelVersion: "v5",
  mode: "Subtitle",
  outputEncodeMode: "Quality",
  eraseRatioLocations: [],
  subtitleFilter: {
    minTextHeightRatio: 0.01,
    maxTextHeightRatio: 0.1,
    centerOffsetRatio: 0.08,
  },
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 保留 6 位小数，避免浮点尾差污染归一化坐标与断言 */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export type SubtitleEraseDragHandle =
  | "n"
  | "s"
  | "e"
  | "w"
  | "ne"
  | "nw"
  | "se"
  | "sw"
  | "move"
  | "create";

/**
 * 把按下后的本地位移应用到起始矩形。
 * 调用方必须始终传入 pointerdown 时的矩形，不能把总位移叠在上一帧结果上。
 */
export function applySubtitleEraseDrag(
  start: DisplayRect,
  handle: SubtitleEraseDragHandle,
  dx: number,
  dy: number,
): DisplayRect {
  if (handle === "move") {
    return { ...start, x: start.x + dx, y: start.y + dy };
  }

  let { x, y, width, height } = start;
  if (handle.includes("e") || handle === "create") width += dx;
  if (handle.includes("w")) {
    x += dx;
    width -= dx;
  }
  if (handle.includes("s") || handle === "create") height += dy;
  if (handle.includes("n")) {
    y += dy;
    height -= dy;
  }

  if (width < 0) {
    x += width;
    width = -width;
  }
  if (height < 0) {
    y += height;
    height = -height;
  }
  return { x, y, width, height };
}

/** 屏幕像素位移按画布 zoom 换成节点本地像素后再应用到起始矩形 */
export function applySubtitleEraseDragFromPointer(
  start: DisplayRect,
  handle: SubtitleEraseDragHandle,
  screenDx: number,
  screenDy: number,
  zoom: number,
): DisplayRect {
  const z = zoom > 0 ? zoom : 1;
  return applySubtitleEraseDrag(start, handle, screenDx / z, screenDy / z);
}

/** 官方输入上限 2K，按最长边判定 */
export const SUBTITLE_ERASE_MAX_INPUT_EDGE = 2560;

/**
 * 计算 `object-contain` 后视频在容器内的真实内容区。
 * 媒体尺寸未知时返回空矩形，避免把容器黑边当成可框选内容区。
 */
export function getContainedMediaRect(
  container: DisplaySize,
  media: DisplaySize,
): DisplayRect {
  const containerWidth = Math.max(0, container.width);
  const containerHeight = Math.max(0, container.height);

  if (media.width <= 0 || media.height <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const scale = Math.min(containerWidth / media.width, containerHeight / media.height);
  const width = round(media.width * scale);
  const height = round(media.height * scale);

  return {
    x: round((containerWidth - width) / 2),
    y: round((containerHeight - height) / 2),
    width,
    height,
  };
}

/** 把容器坐标系下的显示矩形换算为内容区归一化矩形 */
export function displayRectToNormalizedRect(
  rect: DisplayRect,
  mediaRect: DisplayRect,
): NormalizedSubtitleEraseRect {
  if (mediaRect.width <= 0 || mediaRect.height <= 0) {
    return { topLeftX: 0, topLeftY: 0, bottomRightX: 0, bottomRightY: 0 };
  }

  return normalizeSubtitleEraseRect({
    topLeftX: (rect.x - mediaRect.x) / mediaRect.width,
    topLeftY: (rect.y - mediaRect.y) / mediaRect.height,
    bottomRightX: (rect.x + rect.width - mediaRect.x) / mediaRect.width,
    bottomRightY: (rect.y + rect.height - mediaRect.y) / mediaRect.height,
  });
}

/** 把内容区归一化矩形还原为容器坐标系下的显示矩形 */
export function normalizedRectToDisplayRect(
  rect: NormalizedSubtitleEraseRect,
  mediaRect: DisplayRect,
): DisplayRect {
  const normalized = normalizeSubtitleEraseRect(rect);
  return {
    x: round(mediaRect.x + normalized.topLeftX * mediaRect.width),
    y: round(mediaRect.y + normalized.topLeftY * mediaRect.height),
    width: round((normalized.bottomRightX - normalized.topLeftX) * mediaRect.width),
    height: round((normalized.bottomRightY - normalized.topLeftY) * mediaRect.height),
  };
}

/** 反向拖拽产生的矩形统一规范为左上/右下，并 clamp 到 [0,1] */
export function normalizeSubtitleEraseRect(
  rect: NormalizedSubtitleEraseRect,
): NormalizedSubtitleEraseRect {
  const left = clamp01(rect.topLeftX);
  const right = clamp01(rect.bottomRightX);
  const top = clamp01(rect.topLeftY);
  const bottom = clamp01(rect.bottomRightY);

  return {
    topLeftX: round(Math.min(left, right)),
    topLeftY: round(Math.min(top, bottom)),
    bottomRightX: round(Math.max(left, right)),
    bottomRightY: round(Math.max(top, bottom)),
  };
}

/**
 * 拖拽产生的矩形是否达到可提交尺寸：宽高都不小于视频内容区的 1%。
 * 归一化坐标本身就是内容区占比，因此直接比 0.01。
 */
export function isSubtitleEraseRectLargeEnough(
  rect: NormalizedSubtitleEraseRect,
): boolean {
  const normalized = normalizeSubtitleEraseRect(rect);
  return (
    normalized.bottomRightX - normalized.topLeftX >= MIN_SUBTITLE_ERASE_RECT_RATIO &&
    normalized.bottomRightY - normalized.topLeftY >= MIN_SUBTITLE_ERASE_RECT_RATIO
  );
}

/**
 * 写入单个区域：`index` 命中已有区域则替换，等于长度则追加。
 * 越界索引或已达上限时原样返回，交由调用方保持引用稳定。
 */
export function replaceSubtitleEraseRect(
  regions: NormalizedSubtitleEraseRect[],
  index: number,
  rect: NormalizedSubtitleEraseRect,
): NormalizedSubtitleEraseRect[] {
  if (!Number.isInteger(index) || index < 0 || index > regions.length) {
    return regions;
  }
  if (index === regions.length && regions.length >= MAX_SUBTITLE_ERASE_REGIONS) {
    return regions;
  }

  const next = [...regions];
  next[index] = normalizeSubtitleEraseRect(rect);
  return next;
}

function sumSegmentSeconds(
  segments: SubtitleEraseTimeSegment[],
  duration: number,
): number {
  return segments.reduce((total, segment) => {
    const start = Math.max(0, Math.min(segment.startTime, duration));
    const end = Math.max(0, Math.min(segment.endTime, duration));
    return end > start ? total + (end - start) : total;
  }, 0);
}

/** 与后端 `resolveSubtitleEraseBillableSeconds` 保持同一口径，用于本地预估积分 */
export function resolveSubtitleEraseBillableSeconds(
  duration: number,
  filter?: SubtitleEraseTimeFilter,
): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  if (!filter || filter.segments.length === 0) return duration;

  const covered = sumSegmentSeconds(filter.segments, duration);
  const billable = filter.mode === "skip" ? duration - covered : covered;
  return Math.max(0, round(billable));
}

function validateRegions(regions: NormalizedSubtitleEraseRect[], t?: CanvasToolsT): string[] {
  if (regions.length > MAX_SUBTITLE_ERASE_REGIONS) {
    return [
      canvasText(t, "erase.maxRegions", `擦除区域最多支持 ${MAX_SUBTITLE_ERASE_REGIONS} 个`, {
        count: MAX_SUBTITLE_ERASE_REGIONS,
      }),
    ];
  }

  const errors: string[] = [];
  regions.forEach((region, index) => {
    const values = [
      region.topLeftX,
      region.topLeftY,
      region.bottomRightX,
      region.bottomRightY,
    ];
    const outOfRange = values.some(
      (value) => !Number.isFinite(value) || value < 0 || value > 1,
    );
    const degenerate =
      region.bottomRightX <= region.topLeftX || region.bottomRightY <= region.topLeftY;
    if (outOfRange || degenerate) {
      errors.push(
        canvasText(t, "erase.badRegion", `擦除区域 ${index + 1} 的范围无效`, {
          index: index + 1,
        }),
      );
    }
  });
  return errors;
}

function validateTimeSegments(
  filter: SubtitleEraseTimeFilter | undefined,
  duration: number,
  t?: CanvasToolsT,
): string[] {
  if (!filter) return [];
  if (filter.segments.length === 0) {
    return [canvasText(t, "erase.needSegment", "请至少添加一个时间段")];
  }

  const errors: string[] = [];
  filter.segments.forEach((segment, index) => {
    if (!Number.isFinite(segment.startTime) || segment.startTime < 0) {
      errors.push(
        canvasText(t, "erase.badStart", `时间段 ${index + 1} 的开始时间无效`, {
          index: index + 1,
        }),
      );
      return;
    }
    if (!Number.isFinite(segment.endTime) || segment.endTime <= segment.startTime) {
      errors.push(
        canvasText(t, "erase.badEnd", `时间段 ${index + 1} 的结束时间必须大于开始时间`, {
          index: index + 1,
        }),
      );
      return;
    }
    if (segment.endTime > duration) {
      errors.push(
        canvasText(t, "erase.overDuration", `时间段 ${index + 1} 超出视频时长`, {
          index: index + 1,
        }),
      );
    }
  });
  if (errors.length > 0) return errors;

  const sorted = [...filter.segments].sort((a, b) => a.startTime - b.startTime);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].startTime < sorted[i - 1].endTime) {
      return [canvasText(t, "erase.overlap", "时间段不能重叠")];
    }
  }

  if (resolveSubtitleEraseBillableSeconds(duration, filter) <= 0) {
    return [canvasText(t, "erase.zeroDuration", "待擦除时长为 0，请调整时间段")];
  }
  return [];
}

function validateSubtitleFilter(
  filter: SubtitleEraseSubtitleFilter,
  t?: CanvasToolsT,
): string[] {
  const inRange = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;

  if (!inRange(filter.minTextHeightRatio) || !inRange(filter.maxTextHeightRatio)) {
    return [canvasText(t, "erase.heightRange", "字幕高度占比需在 0 到 1 之间")];
  }
  if (filter.minTextHeightRatio > filter.maxTextHeightRatio) {
    return [canvasText(t, "erase.heightOrder", "字幕最小高度占比不能大于最大高度占比")];
  }
  if (!inRange(filter.centerOffsetRatio)) {
    return [canvasText(t, "erase.offsetRange", "字幕中心偏移占比需在 0 到 1 之间")];
  }
  return [];
}

export interface SubtitleEraseNodeChrome {
  /** 节点工具栏中的字幕擦除入口 */
  showEntry: boolean;
  showNodeToolbar: boolean;
  showOperationPanel: boolean;
  showResizer: boolean;
}

/**
 * 字幕擦除模式下节点常规 chrome 的可见性。
 * 擦除模式全部隐藏，让框选区域独占节点；非擦除模式沿用 VideoNode 原有条件。
 */
export function resolveSubtitleEraseNodeChrome(context: {
  selected: boolean;
  /** 单选（selected 且画布仅选中 1 个节点） */
  showSingle: boolean;
  isReadOnly: boolean;
  hasVideo: boolean;
  isSubtitleEraseMode: boolean;
}): SubtitleEraseNodeChrome {
  if (context.isSubtitleEraseMode) {
    return {
      showEntry: false,
      showNodeToolbar: false,
      showOperationPanel: false,
      showResizer: false,
    };
  }
  const showNodeToolbar = context.showSingle && !context.isReadOnly && context.hasVideo;
  return {
    showEntry: showNodeToolbar,
    showNodeToolbar,
    showOperationPanel: context.showSingle,
    showResizer: context.selected && !context.isReadOnly,
  };
}

export type SubtitleEraseSubmitFailureAction =
  | "none"
  | "remove-node-and-edge"
  | "mark-failed";

/**
 * 提交失败后的下游节点处置：
 * 任务已创建就保留节点写失败态便于追踪，否则回收预创建的节点与连线。
 */
export function resolveSubtitleEraseSubmitFailure(context: {
  taskCreated: boolean;
  createdNodeId: string | null;
}): SubtitleEraseSubmitFailureAction {
  if (!context.createdNodeId) return "none";
  return context.taskCreated ? "mark-failed" : "remove-node-and-edge";
}

/**
 * 提交前的整体校验。错误顺序固定为：
 * 区域数量 → 区域几何 → 时间段 → 字幕阈值，便于工具栏稳定展示首条错误。
 */
export function validateSubtitleEraseDraft(
  draft: SubtitleEraseDraft,
  duration: number,
  t?: CanvasToolsT,
): string[] {
  if (!Number.isFinite(duration) || duration <= 0) {
    return [canvasText(t, "erase.noDuration", "无法获取视频时长")];
  }

  const errors = [
    ...validateRegions(draft.eraseRatioLocations, t),
    ...validateTimeSegments(draft.timeSegmentFilter, duration, t),
  ];

  // Text 模式不下发字幕过滤器，草稿里的阈值保留但不校验
  if (draft.mode === "Subtitle") {
    errors.push(...validateSubtitleFilter(draft.subtitleFilter, t));
  }

  return errors;
}

/** 提交体：Text 模式省略 subtitleFilter，避免供应商按字幕规则过滤 */
export type SubtitleEraseSubmitBody = Omit<SubtitleEraseDraft, "subtitleFilter"> & {
  subtitleFilter?: SubtitleEraseSubtitleFilter;
};

export function buildSubtitleEraseSubmitBody(draft: SubtitleEraseDraft): SubtitleEraseSubmitBody {
  const { subtitleFilter, ...rest } = draft;
  if (draft.mode === "Subtitle") {
    return { ...rest, subtitleFilter };
  }
  return rest;
}

export function isSubtitleEraseInputWithin2K(width: number, height: number): boolean {
  return Math.max(width, height) <= SUBTITLE_ERASE_MAX_INPUT_EDGE;
}

export function resolveSubtitleErasePricingBlockReason(_context: {
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  t?: CanvasToolsT;
}): string | null {
  return null;
}

export function resolveSubtitleEraseSubmitBlockReason(context: {
  isSubmitting: boolean;
  draft: SubtitleEraseDraft;
  duration: number;
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  t?: CanvasToolsT;
}): string | null {
  if (context.isSubmitting) return canvasText(context.t, "toast.submitting", "提交中...");
  const draftError = validateSubtitleEraseDraft(context.draft, context.duration, context.t)[0];
  if (draftError) return draftError;
  return resolveSubtitleErasePricingBlockReason({
    estimatedCreditsCents: context.estimatedCreditsCents,
    pricingPending: context.pricingPending,
    pricingError: context.pricingError,
    t: context.t,
  });
}

export function resolveSubtitleEraseCreditsPlaceholder(context: {
  estimatedCreditsCents: number | null;
  pricingPending: boolean;
  pricingError: boolean;
  t?: CanvasToolsT;
}): string {
  if (context.estimatedCreditsCents !== null) {
    return "";
  }
  if (context.pricingError) return canvasText(context.t, "toast.pricingFailed", "定价失败");
  if (context.pricingPending) return canvasText(context.t, "toast.pricingLoadingShort", "定价加载中");
  return canvasText(context.t, "activity.summary.empty", "—");
}

export function shouldExitSubtitleEraseOnEscape(context: {
  isMode: boolean;
  isSubmitting: boolean;
  isTextEntry: boolean;
  hasOpenOverlay: boolean;
}): boolean {
  return (
    context.isMode &&
    !context.isSubmitting &&
    !context.isTextEntry &&
    !context.hasOpenOverlay
  );
}

/** 字幕识别阈值只在 Subtitle 模式生效，Text 模式不应展示高级入口 */
export function shouldShowSubtitleEraseAdvanced(mode: SubtitleEraseMode): boolean {
  return mode === "Subtitle";
}

export function resolveSubtitleEraseTimeButtonLabel(
  filter?: SubtitleEraseTimeFilter,
  t?: CanvasToolsT,
): string {
  if (!filter || filter.segments.length === 0) return canvasText(t, "erase.whole", "全片");
  const count = filter.segments.length;
  return filter.mode === "skip"
    ? canvasText(t, "erase.skipCount", `跳过 ${count} 段`, { count })
    : canvasText(t, "erase.selectedCount", `处理 ${count} 段`, { count });
}

export function createDefaultSubtitleEraseTimeSegment(
  duration: number,
  mode: SubtitleEraseTimeMode = "selected",
): SubtitleEraseTimeSegment {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 1;
  if (mode === "skip") {
    const endTime =
      safeDuration <= 1 ? round(safeDuration / 2) : Math.min(1, round(safeDuration - 0.1));
    return { startTime: 0, endTime: Math.min(endTime, safeDuration) };
  }
  return { startTime: 0, endTime: Math.min(safeDuration, 5) };
}

export function createNextSubtitleEraseTimeSegment(
  segments: SubtitleEraseTimeSegment[],
  duration: number,
): SubtitleEraseTimeSegment | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  if (segments.length === 0) {
    return createDefaultSubtitleEraseTimeSegment(duration, "selected");
  }
  const lastEnd = segments[segments.length - 1].endTime;
  if (!Number.isFinite(lastEnd) || lastEnd >= duration) return null;
  const start = Math.max(0, lastEnd);
  const end = Math.min(duration, start + 1);
  if (end <= start) return null;
  return { startTime: start, endTime: end };
}

export function parseSubtitleEraseTimeInput(raw: string): number | null {
  if (raw.trim() === "") return null;
  const next = Number(raw);
  return Number.isFinite(next) ? next : null;
}

export function formatSubtitleEraseDurationLabel(duration: number): string {
  if (!Number.isFinite(duration) || duration <= 0) return "0";
  const rounded = Math.round(duration * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * 时间范围切换：全片清空过滤器；选定/跳过且当前没有片段时自动补一段，
 * 避免出现「0 个时间段」却按全片计费、后端又 400 的中间态。
 */
export function resolveSubtitleEraseTimeFilter(
  mode: SubtitleEraseTimeMode | "all",
  current: SubtitleEraseTimeFilter | undefined,
  duration: number,
): SubtitleEraseTimeFilter | undefined {
  if (mode === "all") return undefined;
  return {
    mode,
    segments:
      current?.segments.length
        ? current.segments
        : [createDefaultSubtitleEraseTimeSegment(duration, mode)],
  };
}

export function resolveSubtitleEraseRegionCountLabel(count: number, t?: CanvasToolsT): string {
  return count > 0
    ? canvasText(t, "erase.regionCount", `区域 ${count}/${MAX_SUBTITLE_ERASE_REGIONS}`, {
        count,
        max: MAX_SUBTITLE_ERASE_REGIONS,
      })
    : canvasText(t, "erase.auto", "自动检测");
}

export function resolveSubtitleEraseRegionHint(
  mode: SubtitleEraseMode,
  regionCount: number,
  t?: CanvasToolsT,
): string | null {
  if (regionCount > 0) return null;
  return mode === "Text"
    ? canvasText(t, "erase.textHint", "未框选时处理整幅画面中的文字")
    : canvasText(t, "erase.subtitleHint", "未框选时默认处理画面下半 50% 的字幕");
}

/** 与 HD 增强卡片 `mt-4` 对齐的节点底边间距 */
export const SUBTITLE_ERASE_TOOLBAR_GAP = 16;

/**
 * 工具栏挂在节点内用 CSS 跟随（与 HD 增强相同）。
 * scale(1/zoom) 抵消 React Flow 视口缩放，平移时不改 JS 坐标，避免闪烁。
 */
export function resolveSubtitleEraseToolbarFollowStyle(zoom: number): {
  transform: string;
  transformOrigin: string;
} {
  return resolveCanvasNodeFollowStyle(zoom);
}

/**
 * 提交失败回滚时从「当前」画布快照里去掉预创建节点，避免用 addNodeAfter 当时的旧 nextNodes 覆盖并发编辑。
 */
export function excludeNodeFromFlowGraph<
  TNode extends { id: string },
  TEdge extends { source: string; target: string },
>(nodes: TNode[], edges: TEdge[], nodeId: string): { nodes: TNode[]; edges: TEdge[] } {
  if (!nodeId) {
    return { nodes, edges };
  }
  return {
    nodes: nodes.filter((node) => node.id !== nodeId),
    edges: edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
  };
}
