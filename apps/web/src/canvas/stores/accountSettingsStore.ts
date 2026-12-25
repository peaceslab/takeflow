import { create } from "zustand";
import type { AccountSettingsTab } from "@canvas/components/account-settings/types";
import { DEFAULT_ACCOUNT_SETTINGS_TAB } from "@canvas/components/account-settings/types";
import { useUserStore } from "@canvas/stores/userStore";

interface AccountSettingsStore {
  open: boolean;
  activeTab: AccountSettingsTab;
  openSettings: (tab?: AccountSettingsTab) => void;
  closeSettings: () => void;
  setActiveTab: (tab: AccountSettingsTab) => void;
}

export const useAccountSettingsStore = create<AccountSettingsStore>((set) => ({
  open: false,
  activeTab: DEFAULT_ACCOUNT_SETTINGS_TAB,
  openSettings: (tab) => {
    const requiresPhoneBind = useUserStore.getState().requiresPhoneBind;
    set({
      open: true,
      activeTab: requiresPhoneBind
        ? "personal"
        : (tab ?? DEFAULT_ACCOUNT_SETTINGS_TAB),
    });
  },
  closeSettings: () => set({ open: false }),
  setActiveTab: (tab) => {
    const requiresPhoneBind = useUserStore.getState().requiresPhoneBind;
    if (requiresPhoneBind && tab !== "personal") return;
    set({ activeTab: tab });
  },
}));
