import type { AssetListScope } from "@canvas/types/asset";

export type AssetOwnershipHint = {
  ownerType?: string | null;
  ownerId?: string | null;
};

/**
 * 资产读写请求头（与当前资产库 Tab 对齐，避免误用侧栏工作区头）。
 * personal：omitTeamContext。
 * team：有 teamId 时显式 X-Team-Id；缺 teamId 时不 omit，沿用工作区头（兼容剪辑弹窗 getAssets）。
 * public：默认 omit；团队公开资产须带对应 X-Team-Id，否则 DELETE 会 403。
 */
export function assetOwnerRequestOptions(
  scope: AssetListScope,
  teamId?: string | null,
  ownership?: AssetOwnershipHint,
): { teamIdHeaderOverride: string } | { omitTeamContext: true } | Record<string, never> {
  if (scope === "public" && ownership?.ownerType === "team") {
    const id = ownership.ownerId?.trim() || teamId?.trim() || "";
    if (!id) {
      return {};
    }
    return { teamIdHeaderOverride: id };
  }
  if (scope === "team") {
    const id = teamId?.trim() ?? "";
    if (!id) {
      return {};
    }
    return { teamIdHeaderOverride: id };
  }
  return { omitTeamContext: true };
}
