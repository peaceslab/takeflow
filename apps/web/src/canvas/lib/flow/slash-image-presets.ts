/** 与后端 `slash-image-preset-bodies.json` 的 key 一致 */
export const SLASH_IMAGE_LABEL_TO_PRESET_ID: Record<string, string> = {
  "HD画质增强": "image-slash-hd-enhance",
  "[同场景多机位]4宫格": "image-slash-storyboard-2x2",
  "[同场景多机位]9宫格": "image-slash-storyboard-3x3",
  "[长叙事多机位]9宫格": "image-slash-long-narrative-9",
  "[长叙事多机位]16宫格": "image-slash-long-narrative-16",
  "[长叙事多机位]25宫格": "image-slash-long-narrative-25",
  角色视图生成: "image-slash-character-sheet",
  "3D导演模式构图": "image-slash-director-3d-compose",
};

export function resolveSlashImagePresetIdFromLabel(
  label: string | null | undefined,
): string | undefined {
  if (!label || typeof label !== "string") return undefined;
  const k = label.trim();
  if (!k) return undefined;
  return SLASH_IMAGE_LABEL_TO_PRESET_ID[k];
}

const SLASH_IMAGE_PRESET_ID_TO_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(SLASH_IMAGE_LABEL_TO_PRESET_ID).map(([label, id]) => [id, label]),
);

export function resolveSlashImageLabelFromPresetId(
  presetId: string | null | undefined,
): string | undefined {
  if (!presetId || typeof presetId !== "string") return undefined;
  const k = presetId.trim();
  if (!k) return undefined;
  return SLASH_IMAGE_PRESET_ID_TO_LABEL[k];
}
