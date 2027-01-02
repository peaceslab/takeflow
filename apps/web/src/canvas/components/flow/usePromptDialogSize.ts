"use client";

import { useLayoutEffect, useState, useRef, useCallback } from "react";

/** 弹窗模式右下角拖拽改宽高的最小尺寸（px） */
const DIALOG_RESIZE_MIN_W = 360;
/** 放大弹窗可拖拽最小高度（px）；低于此值不允许继续缩小 */
const DIALOG_RESIZE_MIN_H = 216;

/** 放大弹窗默认打开高度占视口比例（固定默认高，与内容长短无关），并受 90vh 上限约束 */
const DIALOG_DEFAULT_H_VH_RATIO = 0.6;
export const DIALOG_MAX_H_VH_RATIO = 0.9;

/** 放大弹窗固定默认高度（px）：与提示词是否为空无关，长文在内部滚动 */
export function getDialogDefaultHeightPx(): number {
  if (typeof window === "undefined") return DIALOG_RESIZE_MIN_H;
  const maxH = window.innerHeight * DIALOG_MAX_H_VH_RATIO;
  const preferred = window.innerHeight * DIALOG_DEFAULT_H_VH_RATIO;
  return Math.round(Math.min(maxH, Math.max(DIALOG_RESIZE_MIN_H, preferred)));
}

export function usePromptDialogSize(expanded: boolean) {
  // 弹窗模式自定义尺寸（用户从右下角拖拽改变宽高）。null = 使用默认 CSS 尺寸。
  // 仅 expanded 模式生效，非持久化；关闭弹窗时重置。
  const [dialogSize, setDialogSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  // 弹窗可拖拽最小宽度：动态按底部工具栏完整内容宽度测量，适配不同节点工具栏内容差异。
  const [dialogMinW, setDialogMinW] = useState(DIALOG_RESIZE_MIN_W);
  // 弹窗可拖拽最小高度：固定为 DIALOG_RESIZE_MIN_H，向下拖拽不低于此值。
  const [dialogMinH, setDialogMinH] = useState(DIALOG_RESIZE_MIN_H);
  // 弹窗默认打开高度：固定视口比例（与内容无关）；null = 尚未写入。
  const [dialogDefaultH, setDialogDefaultH] = useState<number | null>(null);
  // 是否已在本次展开写入默认高度（state 而非 ref：false→true 保证重渲染后 height 落地）。
  // 收起时重置；下次放大重新按当前视口计算固定默认高。
  const [dialogDefaultHReady, setDialogDefaultHReady] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const dialogContentRef = useRef<HTMLDivElement | null>(null);
  const dialogResizeStartRef = useRef<{
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  } | null>(null);

  const handleDialogResizePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = dialogResizeStartRef.current;
      if (!start) return;
      // 阻止冒泡到 React Flow 画布的 pointer 处理，避免拖拽时触发画布平移/节点拖动。
      e.stopPropagation();
      // 保险：即便 setPointerCapture 已保证 pointerup 必达，仍校验主键未按下的极端情况并终止。
      if (!(e.buttons & 1)) {
        dialogResizeStartRef.current = null;
        return;
      }
      // 保留 Radix 居中 transform：宽度从中心对称增长，右下角 1:1 跟随指针。
      // 推导：corner = center + w/2，corner 随指针移动 dw → w 增长 2*dw。
      const maxW = window.innerWidth - 16;
      const maxH = Math.round(window.innerHeight * DIALOG_MAX_H_VH_RATIO);
      const rawW = start.startW + 2 * (e.clientX - start.startX);
      const rawH = start.startH + 2 * (e.clientY - start.startY);
      const nextW = Math.min(maxW, Math.max(dialogMinW, rawW));
      const nextH = Math.min(maxH, Math.max(dialogMinH, rawH));
      // 触顶/触底重置起点：消除拉过视口极值后回拖无反应的死区。
      // 重置后下一帧 dw/dh 以当前指针位置为基准、以 clamped 值为新起点，回拖立即生效。
      if (nextW !== rawW) {
        start.startW = nextW;
        start.startX = e.clientX;
      }
      if (nextH !== rawH) {
        start.startH = nextH;
        start.startY = e.clientY;
      }
      setDialogSize({ width: nextW, height: nextH });
    },
    [dialogMinW, dialogMinH],
  );

  const handleDialogResizePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // 阻止冒泡到 React Flow 画布：pointerdown 已被 stopPropagation，画布未捕获该指针，
      // 若 pointerup 冒泡到画布的 onPointerUp 会触发 releasePointerCapture 抛 NotFoundError。
      e.stopPropagation();
      dialogResizeStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // 释放捕获可能因指针已离开等抛错，忽略。
      }
    },
    [],
  );

  // 弹窗右下角拖拽改宽高：pointerdown 记录起始尺寸并捕获指针；pointermove 从中心对称缩放；pointerup 释放。
  // 使用 Pointer Events + setPointerCapture：鼠标/触摸/触控笔统一覆盖，且指针离开窗口仍能收到 pointerup，
  // 避免窗口外松开导致拖拽不终止；元素级处理器随卸载自动清理，无 window 监听泄漏。
  const handleDialogResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const content = dialogContentRef.current;
      if (!content || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 捕获失败不阻塞拖拽，退化到元素内移动仍可用。
      }
      // 用 offsetWidth/offsetHeight（布局尺寸，不受 transform 影响），与 dialogMinH 测量口径一致，
      // 避免开屏 zoom 动画期间 getBoundingClientRect 被缩放导致首帧跳变。
      // 不在 pointerdown 时 setDialogSize：避免从默认类尺寸切换到显式尺寸造成视觉跳动（点一下变形）。
      dialogResizeStartRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startW: content.offsetWidth,
        startH: content.offsetHeight,
      };
    },
    [],
  );

  // 键盘可操作：方向键调整宽高（Shift 加大步长），Esc 失焦交还操作。
  const handleDialogResizeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const content = dialogContentRef.current;
      if (!content) return;
      const step = e.shiftKey ? 32 : 8;
      let dw = 0;
      let dh = 0;
      switch (e.key) {
        case "ArrowRight":
          dw = step;
          break;
        case "ArrowLeft":
          dw = -step;
          break;
        case "ArrowDown":
          dh = step;
          break;
        case "ArrowUp":
          dh = -step;
          break;
        case "Escape":
          e.currentTarget.blur();
          return;
        default:
          return;
      }
      e.preventDefault();
      const maxW = window.innerWidth - 16;
      const maxH = Math.round(window.innerHeight * DIALOG_MAX_H_VH_RATIO);
      setDialogSize({
        width: Math.min(maxW, Math.max(dialogMinW, content.offsetWidth + dw)),
        height: Math.min(maxH, Math.max(dialogMinH, content.offsetHeight + dh)),
      });
    },
    [dialogMinW, dialogMinH],
  );

  // 动态测量弹窗最小可拖拽宽度：按底部工具栏自然内容宽度（max-content）+ 内边距。
  // 不同节点工具栏内容（模型名/设置项/按钮）不同，据此自适应最小宽度，避免拖窄后工具栏被裁剪。
  // 注意：工具栏 flex-nowrap 在窄容器下会收缩，直接读 scrollWidth 得到的是收缩后宽度，
  // 故先临时设 width:max-content 测自然宽度再还原（useLayoutEffect 在 paint 前同步完成，无闪烁）。
  useLayoutEffect(() => {
    if (!expanded) return;
    const tb = toolbarRef.current;
    // 宽度：有 toolbar 再测；无 toolbar 不 early return，避免首帧高度逻辑被跳过（main）。
    if (tb) {
      const prevWidth = tb.style.width;
      tb.style.width = "max-content";
      const natural = tb.scrollWidth;
      tb.style.width = prevWidth;
      // cardContainer p-3 左右共 24 + 边框/余量
      const min = Math.max(DIALOG_RESIZE_MIN_W, natural + 28);
      setDialogMinW((prev) => (Math.abs(prev - min) > 1 ? min : prev));
    }
    // 默认高度：不依赖 toolbarRef。
    // - 有 content 时：按自然高度与 60vh 取大、封顶 90vh（当前分支），首次冻结后长文改走编辑器内滚动。
    // - content 未挂载时：用固定默认高度兜底（main），避免首帧塌缩。
    if (!dialogSize && !dialogDefaultHReady) {
      setDialogMinH(DIALOG_RESIZE_MIN_H);
      const content = dialogContentRef.current;
      const maxH = window.innerHeight * DIALOG_MAX_H_VH_RATIO;
      if (content) {
        const naturalH = content.offsetHeight;
        const defaultH = Math.round(
          Math.min(
            maxH,
            Math.max(naturalH, window.innerHeight * DIALOG_DEFAULT_H_VH_RATIO),
          ),
        );
        setDialogDefaultH((prev) =>
          prev == null || Math.abs(prev - defaultH) > 1 ? defaultH : prev,
        );
      } else {
        setDialogDefaultH(getDialogDefaultHeightPx());
      }
      setDialogDefaultHReady(true);
    }
  }, [expanded, dialogSize, dialogDefaultHReady]);
  const resetDialog = useCallback((opening: boolean) => {
    setDialogMinH(DIALOG_RESIZE_MIN_H);
    setDialogDefaultH(opening ? getDialogDefaultHeightPx() : null);
    setDialogDefaultHReady(opening);
    if (!opening) setDialogSize(null);
  }, []);
  return {
    resetDialog,
    dialogSize,
    dialogMinW,
    dialogDefaultH,
    dialogDefaultHReady,
    toolbarRef,
    dialogContentRef,
    handleDialogResizePointerMove,
    handleDialogResizePointerUp,
    handleDialogResizePointerDown,
    handleDialogResizeKeyDown,
  };
}
