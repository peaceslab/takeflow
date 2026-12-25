export const GROUP_BG_TOKENS = [
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "purple",
] as const;

export type GroupBgToken = (typeof GROUP_BG_TOKENS)[number];

/** 色板圆点（纯色） */
export const GROUP_BG_SWATCH_RGB: Record<GroupBgToken, string> = {
  red: "rgb(150, 66, 67)",
  orange: "rgb(131, 73, 21)",
  yellow: "rgb(143, 128, 48)",
  green: "rgb(61, 115, 68)",
  cyan: "rgb(51, 114, 130)",
  blue: "rgb(43, 82, 132)",
  purple: "rgb(118, 56, 134)",
};

/** 工具栏圆点 + 分组卡片背景（同系表面色） */
export const GROUP_BG_SURFACE_RGBA: Record<GroupBgToken, string> = {
  red: "rgba(55, 38, 38, 0.8)",
  orange: "rgba(51, 40, 29, 0.8)",
  yellow: "rgba(54, 51, 35, 0.8)",
  green: "rgba(37, 48, 39, 0.8)",
  cyan: "rgba(35, 48, 51, 0.8)",
  blue: "rgba(34, 41, 51, 0.8)",
  purple: "rgba(49, 36, 52, 0.8)",
};

export function isLikelyLegacyHexOrCssColor(value: string): boolean {
  const t = value.trim();
  return /^#/.test(t) || /^rgba?\(/i.test(t) || /^hsla?\(/i.test(t);
}

/** 仅接受合法 token；历史 hex/css 视为无效 → 视觉回退默认（不迁移数据） */
export function resolveGroupBgToken(
  raw: string | null | undefined,
): GroupBgToken | null {
  if (raw == null || raw === "") return null;
  const t = String(raw).trim();
  if (isLikelyLegacyHexOrCssColor(t)) return null;
  if ((GROUP_BG_TOKENS as readonly string[]).includes(t)) return t as GroupBgToken;
  return null;
}
