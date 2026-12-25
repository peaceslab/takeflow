"use client";

import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { BUILT_IN_PROMPT_SOURCES, type PromptItem, type PromptSource } from "./prompt-library";

const MAX_FAVORITES = 500;

type CustomSource = { id: string; name: string; url: string };

type PromptLibraryState = {
  disabledSourceIds: string[];
  customSources: CustomSource[];
  favorites: PromptItem[];
  setSourceEnabled: (sourceId: string, enabled: boolean) => void;
  addCustomSource: (name: string, url: string) => void;
  removeCustomSource: (sourceId: string) => void;
  toggleFavorite: (item: PromptItem) => void;
};

export const usePromptLibraryStore = create<PromptLibraryState>()(
  persist(
    (set) => ({
      disabledSourceIds: [],
      customSources: [],
      favorites: [],
      setSourceEnabled: (sourceId, enabled) =>
        set((state) => ({
          disabledSourceIds: enabled
            ? state.disabledSourceIds.filter((id) => id !== sourceId)
            : [...new Set([...state.disabledSourceIds, sourceId])],
        })),
      addCustomSource: (name, url) =>
        set((state) => ({
          customSources: [
            ...state.customSources,
            { id: `custom-${crypto.randomUUID().slice(0, 8)}`, name: name.trim(), url: url.trim() },
          ],
        })),
      removeCustomSource: (sourceId) =>
        set((state) => ({
          customSources: state.customSources.filter((source) => source.id !== sourceId),
          disabledSourceIds: state.disabledSourceIds.filter((id) => id !== sourceId),
        })),
      toggleFavorite: (item) =>
        set((state) => {
          const exists = state.favorites.some((fav) => fav.id === item.id);
          return {
            favorites: exists
              ? state.favorites.filter((fav) => fav.id !== item.id)
              : [item, ...state.favorites].slice(0, MAX_FAVORITES),
          };
        }),
    }),
    {
      name: "takeflow:prompt-library:v1",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ disabledSourceIds, customSources, favorites }) => ({
        disabledSourceIds,
        customSources,
        favorites,
      }),
    },
  ),
);

export function toPromptSource(custom: CustomSource): PromptSource {
  return { id: custom.id, name: custom.name, urls: [custom.url], homepage: custom.url, builtIn: false };
}

export function useAllPromptSources(): PromptSource[] {
  const customSources = usePromptLibraryStore((state) => state.customSources);
  return useMemo(
    () => [...BUILT_IN_PROMPT_SOURCES, ...customSources.map(toPromptSource)],
    [customSources],
  );
}
