import { $get } from "./fetch";

export interface ColorLutCategoryOption {
  id: string;
  name: string;
  nameEn: string | null;
}

export interface ColorLutPreset {
  id: string;
  name: string;
  nameEn: string | null;
  categoryId: string;
  categoryName: string;
  categoryNameEn: string | null;
  lutUrl: string;
  lutSize: number;
  thumbnailUrl: string;
}

export interface ColorLutCatalog {
  presets: ColorLutPreset[];
  categories: ColorLutCategoryOption[];
}

/** 调色预设和分类都是全局运营配置，不带团队上下文。 */
export async function getColorLutCatalog(): Promise<ColorLutCatalog> {
  const [presets, categories] = await Promise.all([
    $get<ColorLutPreset[]>("/color-luts", { omitTeamContext: true }),
    $get<ColorLutCategoryOption[]>("/color-luts/categories", { omitTeamContext: true }),
  ]);
  return { presets, categories };
}
