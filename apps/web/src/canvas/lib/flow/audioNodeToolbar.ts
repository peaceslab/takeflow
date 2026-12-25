import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";

/** 音频节点工具栏：裁剪、调声、下载、放大。 */
export function audioNodeToolbarLayout(): {
  items: ToolbarItemId[];
  overflowItems: ToolbarItemId[];
} {
  return {
    items: ["audioClip", "audioAdjust", "download", "fullscreen"],
    overflowItems: [],
  };
}
