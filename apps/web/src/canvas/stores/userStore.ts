import { create } from "zustand";
import { UserProfile, AuthUser } from "@canvas/types/user";

/** TakeFlow 是单机版，画布始终以这个本地用户身份运行。 */
const LOCAL_USER_ID = "00000000-0000-4000-8000-000000000001";

const LOCAL_USER: AuthUser = {
  id: LOCAL_USER_ID,
  email: "local@localhost",
};

const LOCAL_PROFILE: UserProfile = {
  id: LOCAL_USER_ID,
  email: "local@localhost",
  username: "本地用户",
  avatar_url: null,
  phone: null,
};

interface UserStore {
  user: AuthUser | null;
  profile: UserProfile | null;
  requiresPhoneBind: boolean;
  isLoading: boolean;
  setUser: (user: AuthUser | null) => void;
  setProfile: (profile: UserProfile | null) => void;
  setRequiresPhoneBind: (v: boolean) => void;
  setLoading: (loading: boolean) => void;
  logout: () => Promise<void>;
}

export const useUserStore = create<UserStore>()((set) => ({
  user: LOCAL_USER,
  profile: LOCAL_PROFILE,
  requiresPhoneBind: false,
  isLoading: false,
  setUser: (user) => set({ user }),
  setProfile: (profile) => set({ profile }),
  setRequiresPhoneBind: (requiresPhoneBind) => set({ requiresPhoneBind }),
  setLoading: (isLoading) => set({ isLoading }),
  logout: async () => undefined,
}));
