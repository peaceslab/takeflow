import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type Workspace = 'personal' | 'team';

function computeSelectedTeamId(
  workspace: Workspace,
  currentTeamId: string | null,
): string | null {
  return workspace === 'team' ? currentTeamId : null;
}

interface ContextStore {
  /** 列表/API 工作空间；列表页由 URL `scope` 权威，不持久化 */
  workspace: Workspace;
  /** Popover 选中团队；持久化，刷新不丢 */
  currentTeamId: string | null;
  /**
   * 过渡期：仅当 workspace===team 时等于 currentTeamId，供旧代码 `s.selectedTeamId` 读取
   * @deprecated 优先使用 workspace + currentTeamId
   */
  selectedTeamId: string | null;
  setWorkspace: (workspace: Workspace) => void;
  setCurrentTeamId: (teamId: string | null) => void;
  /** @deprecated 使用 setCurrentTeamId；传 id 时会同时切到 team workspace */
  setSelectedTeamId: (teamId: string | null) => void;
  /** @deprecated 使用 setCurrentTeamId(null) 且 personal workspace */
  clearSelectedTeamId: () => void;
}

type PersistedContextSlice = Pick<ContextStore, 'currentTeamId'>;

/** migrate 入参 = localStorage 里 `state` 字段（非 { state, version } 包装） */
type LegacyPersistedContext = Partial<PersistedContextSlice> & {
  selectedTeamId?: string | null;
  /** 旧版错误 migrate 曾写入的嵌套字段 */
  state?: Partial<PersistedContextSlice> & {
    selectedTeamId?: string | null;
  };
};

export const CONTEXT_STORAGE_KEY = 'context-storage';

/** v2：修正 migrate 误把 persistedState 当成包装对象，导致 selectedTeamId 未迁入 currentTeamId */
const CONTEXT_STORE_VERSION = 2;

function trimTeamId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 从持久化 slice（含旧字段 selectedTeamId）解析 currentTeamId */
function resolvePersistedCurrentTeamId(raw: LegacyPersistedContext): string | null {
  const nested =
    raw.state && typeof raw.state === 'object' ? raw.state : undefined;

  const fromCurrent =
    trimTeamId(raw.currentTeamId) ?? trimTeamId(nested?.currentTeamId);
  if (fromCurrent) return fromCurrent;

  return trimTeamId(raw.selectedTeamId) ?? trimTeamId(nested?.selectedTeamId);
}

function applySelectedTeamIdMirror(
  partial: Pick<ContextStore, 'workspace' | 'currentTeamId'>,
): Pick<ContextStore, 'workspace' | 'currentTeamId' | 'selectedTeamId'> {
  const selectedTeamId = computeSelectedTeamId(partial.workspace, partial.currentTeamId);
  return { ...partial, selectedTeamId };
}

export const useContextStore = create<ContextStore>()(
  persist(
    (set) => ({
      workspace: 'personal',
      currentTeamId: null,
      selectedTeamId: null,
      setWorkspace: (workspace) =>
        set((state) => applySelectedTeamIdMirror({ workspace, currentTeamId: state.currentTeamId })),
      setCurrentTeamId: (currentTeamId) =>
        set((state) => applySelectedTeamIdMirror({ workspace: state.workspace, currentTeamId })),
      setSelectedTeamId: (teamId) =>
        set(() => {
          if (teamId) {
            return applySelectedTeamIdMirror({ workspace: 'team', currentTeamId: teamId });
          }
          return applySelectedTeamIdMirror({ workspace: 'personal', currentTeamId: null });
        }),
      clearSelectedTeamId: () =>
        set(() => applySelectedTeamIdMirror({ workspace: 'personal', currentTeamId: null })),
    }),
    {
      name: CONTEXT_STORAGE_KEY,
      version: CONTEXT_STORE_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedContextSlice => ({
        currentTeamId: state.currentTeamId,
      }),
      migrate: (persistedState) => {
        const raw = (persistedState ?? {}) as LegacyPersistedContext;
        return {
          currentTeamId: resolvePersistedCurrentTeamId(raw),
        } satisfies PersistedContextSlice;
      },
      onRehydrateStorage: () => (state, error) => {
        if (error || !state) return;
        if (!state.currentTeamId) {
          const legacy = trimTeamId(state.selectedTeamId);
          if (legacy) {
            state.currentTeamId = legacy;
          }
        }
        const selectedTeamId = computeSelectedTeamId(state.workspace, state.currentTeamId);
        if (state.selectedTeamId !== selectedTeamId) {
          state.selectedTeamId = selectedTeamId;
        }
      },
    },
  ),
);

/** 与 fetch / 非 React 调用方共享的上下文读取逻辑（读内存 store，含 rehydrate 后的 currentTeamId） */
export function readContextFromStorage(): {
  workspace: Workspace;
  currentTeamId: string | null;
} {
  if (typeof window === 'undefined') {
    return { workspace: 'personal', currentTeamId: null };
  }
  const { workspace, currentTeamId } = useContextStore.getState();
  return { workspace, currentTeamId };
}
