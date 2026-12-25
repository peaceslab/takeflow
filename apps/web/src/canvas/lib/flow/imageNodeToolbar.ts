import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";

/** 图片节点工具栏：画笔、切分、多角度、调色；其余编辑能力进更多菜单。 */
export function imageNodeToolbarLayout(options: {
  hasImages: boolean;
  canMultiAngle: boolean;
  colorGradeEdit?: boolean;
}): { items: ToolbarItemId[]; overflowItems: ToolbarItemId[] } {
  const items: ToolbarItemId[] = ["pen", "gridCrop"];
  if (options.canMultiAngle) items.push("multiAngle");
  if (options.hasImages) items.push("colorLut");
  items.push("download", "fullscreen");

  const overflowItems: ToolbarItemId[] = ["crop"];
  if (options.hasImages) {
    overflowItems.push("expand", "hd");
    if (options.colorGradeEdit) overflowItems.push("colorGradeEdit");
    overflowItems.push("reversePrompt");
  }

  return { items, overflowItems };
}
