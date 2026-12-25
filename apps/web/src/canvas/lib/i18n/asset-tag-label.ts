const TAG_KEYS = {
  角色: "tagRole",
  服化道: "tagWardrobe",
  场景: "tagScene",
  VFX特效: "tagVfx",
  分镜: "tagStoryboard",
  声音: "tagSound",
} as const;

type AssetTagKey = (typeof TAG_KEYS)[keyof typeof TAG_KEYS];

/** 种子标签译成当前语言；管理员后来新建的标签原样显示。 */
export function assetTagLabel(
  t: (key: AssetTagKey) => string,
  value: string | null | undefined,
): string {
  const text = value?.trim() ?? "";
  if (!text) return "";
  const key = TAG_KEYS[text as keyof typeof TAG_KEYS];
  return key ? t(key) : text;
}
