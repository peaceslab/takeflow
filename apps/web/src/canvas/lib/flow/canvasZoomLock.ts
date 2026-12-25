import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";

export interface CanvasZoomLockState {
  locked: boolean;
  blockSelection: boolean;
}

export interface CanvasZoomLock {
  blocked: boolean;
  reason?: string;
}

/**
 * 扩图：blockSelection=true，禁止缩放。
 * 字幕擦除：只占用 expandNodeId，blockSelection=false，应仍可缩放。
 * 提交中：locked=true 且未禁选中，短暂禁止缩放。
 */
export function resolveCanvasZoomLock(
  state: CanvasZoomLockState,
  t?: CanvasToolsT,
): CanvasZoomLock {
  if (state.blockSelection) {
    return { blocked: true, reason: canvasText(t, "toast.zoomExpand", "扩图中不可缩放画布") };
  }
  if (state.locked) {
    return { blocked: true, reason: canvasText(t, "toast.zoomBusy", "处理中不可缩放画布") };
  }
  return { blocked: false };
}
