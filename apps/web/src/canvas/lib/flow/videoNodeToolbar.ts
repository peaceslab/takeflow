import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";

/** 视频节点工具栏：剪辑、截图关键帧、音视频分离、调色、下载、放大。 */
export function videoNodeToolbarLayout(options: {
  showEntry: boolean;
  canSeparate: boolean;
  draftFinal?: boolean;
  colorGradeEdit?: boolean;
}): { items: ToolbarItemId[]; overflowItems: ToolbarItemId[] } {
  const items: ToolbarItemId[] = [];
  if (options.showEntry) items.push("videoClip", "videoFrameCapture");
  if (options.canSeparate) items.push("avSeparate");
  if (options.showEntry) items.push("colorLut");
  if (options.colorGradeEdit) items.push("colorGradeEdit");
  if (options.draftFinal) items.push("draftFinal");
  items.push("download", "fullscreen");

  return { items, overflowItems: [] };
}
