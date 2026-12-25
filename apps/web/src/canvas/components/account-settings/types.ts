import type { LucideIcon } from "lucide-react";
import { Coins, Crown, User, Users } from "lucide-react";

export type AccountSettingsTab = "membership" | "credits" | "personal" | "team";

export type AccountSettingsMenuItem = {
  tab: AccountSettingsTab;
  labelKey: "membership" | "credits" | "personal" | "team";
  icon: LucideIcon;
  /** 无 currentTeamId 管理权限时隐藏（与列表 personal/team Tab 无关） */
  hideWhenNotTeamContext?: boolean;
};

export type AccountSettingsMenuGroup = {
  labelKey: "subscription" | "general";
  items: AccountSettingsMenuItem[];
};

export const ACCOUNT_SETTINGS_MENU_GROUPS: AccountSettingsMenuGroup[] = [
  {
    labelKey: "subscription",
    items: [
      {
        tab: "membership",
        labelKey: "membership",
        icon: Crown,
      },
      {
        tab: "credits",
        labelKey: "credits",
        icon: Coins,
      },
    ],
  },
  {
    labelKey: "general",
    items: [
      {
        tab: "personal",
        labelKey: "personal",
        icon: User,
      },
      {
        tab: "team",
        labelKey: "team",
        icon: Users,
        hideWhenNotTeamContext: true,
      },
    ],
  },
];

export const DEFAULT_ACCOUNT_SETTINGS_TAB: AccountSettingsTab = "personal";

/** 侧栏 / 移动端 Tab 可见菜单项（含团队上下文过滤） */
export function getVisibleAccountSettingsItems(
  requiresPhoneBind = false,
  teamContextCanManage = false,
): AccountSettingsMenuItem[] {
  return ACCOUNT_SETTINGS_MENU_GROUPS.flatMap((group) =>
    group.items.filter(
      (item) =>
        (!requiresPhoneBind || item.tab === "personal") &&
        (!item.hideWhenNotTeamContext || teamContextCanManage),
    ),
  );
}
