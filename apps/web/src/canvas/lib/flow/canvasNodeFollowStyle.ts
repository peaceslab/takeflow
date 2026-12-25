/** 下方面板从顶边往下长，上方工具栏从底边往上长，缩放时贴住节点。 */
export type CanvasNodeFollowAnchor = "top" | "bottom";

/**
 * 抵消 React Flow 视口缩放，让挂在节点上的工具保持屏幕尺寸。
 * 调用方不要再写 `-translate-x-1/2`，水平居中已经包含在 transform 里。
 */
export function resolveCanvasNodeFollowStyle(
  zoom: number,
  anchor: CanvasNodeFollowAnchor = "top",
): {
  transform: string;
  transformOrigin: string;
} {
  const safeZoom = zoom > 0 ? zoom : 1;
  return {
    transform: `translateX(-50%) scale(${1 / safeZoom})`,
    transformOrigin: anchor === "bottom" ? "bottom center" : "top center",
  };
}
