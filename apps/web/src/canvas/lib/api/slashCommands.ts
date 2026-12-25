import { $get } from "./fetch";
import type { SlashCommandCategory, SlashCommandItem } from "@canvas/lib/flow/slashCommandCatalog";

export interface SlashCommandCatalogResponse {
  categories: SlashCommandCategory[];
  commands: SlashCommandItem[];
}

export function getSlashCommands(scene: "image" | "text" | "video") {
  return $get<SlashCommandCatalogResponse>(`/slash-commands?scene=${scene}`, {
    omitTeamContext: true,
  });
}
