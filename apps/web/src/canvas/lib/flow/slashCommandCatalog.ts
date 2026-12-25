export interface SlashCommandCategory {
  id: string;
  name: string;
  nameEn: string;
  sortOrder: number;
}

export interface SlashCommandItem {
  presetKey: string;
  categoryId: string;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  placeholder: string;
  placeholderEn: string;
  thumbnailUrl: string | null;
  sortOrder: number;
}

export function pickSlashCopy(item: SlashCommandItem, locale: string) {
  const english = locale.startsWith("en");
  return {
    label: english ? item.nameEn : item.name,
    description: english ? item.descriptionEn : item.description,
    placeholder: english ? item.placeholderEn : item.placeholder,
  };
}

export function commandsForCategory(
  commands: SlashCommandItem[],
  categoryId: string,
): SlashCommandItem[] {
  return commands
    .filter((command) => command.categoryId === categoryId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}
